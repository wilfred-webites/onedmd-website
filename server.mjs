import express from 'express';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const root = dirname(fileURLToPath(import.meta.url));

function loadLocalEnv() {
  const envPath = join(root, '.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadLocalEnv();

const port = Number(process.env.PORT || 3000);
const hosted = Boolean(
  process.env.RENDER ||
  process.env.RAILWAY_ENVIRONMENT ||
  process.env.FLY_APP_NAME ||
  process.env.NODE_ENV === 'production'
);
const host = process.env.HOST || (hosted ? '0.0.0.0' : '127.0.0.1');
const dataFolder = process.env.DATA_DIR || join(root, 'data');
const dataFile = join(dataFolder, 'projects.json');
const tempFile = join(dataFolder, 'projects.tmp');
const estimatesFile = join(dataFolder, 'estimates.json');
const estimatesTemp = join(dataFolder, 'estimates.tmp');
const inbox = process.env.ESTIMATE_EMAIL || 'Onedmdgeneral@outlook.com';
const username = process.env.ADMIN_USER || 'Luis';
const password = process.env.ADMIN_PASSWORD || '';

function configuredOrigins() {
  const origins = new Set();
  for (const value of [process.env.PUBLIC_ORIGIN, process.env.RENDER_EXTERNAL_URL]) {
    if (value) origins.add(value.trim().replace(/\/$/, ''));
  }
  if (!origins.size) origins.add(`http://127.0.0.1:${port}`);
  return origins;
}

function siteOrigin(request) {
  const forwardedHost = request.get('x-forwarded-host') || request.get('host') || '';
  const hostname = forwardedHost.split(',')[0].trim();
  const forwardedProto = request.get('x-forwarded-proto');
  const proto = (forwardedProto ? forwardedProto.split(',')[0].trim() : request.protocol) || 'http';
  return hostname ? `${proto}://${hostname}` : '';
}

function allowedOrigin(request) {
  const originHeader = request.get('Origin') || '';
  if (!originHeader) return false;
  if (configuredOrigins().has(originHeader)) return true;
  return originHeader === siteOrigin(request);
}

function publicSite() {
  return [...configuredOrigins()][0];
}

for (const filename of ['index.html', 'style.css', 'login.html', 'admin.html', 'services.html', 'our-work.html', 'site.js', 'gallery.json', 'robots.txt', 'sitemap.xml']) {
  if (!existsSync(join(root, filename))) {
    console.error(`Missing ${filename}. Save it next to server.mjs.`);
    process.exit(1);
  }
}

if (password.length < 16) {
  console.error('Set ADMIN_PASSWORD in .env or the host environment to at least 16 characters.');
  process.exit(1);
}

if (hosted) app.set('trust proxy', 1);

const hash = value => createHash('sha256').update(value).digest();
const expectedPassword = hash(password);
const sessions = new Map();
const lifetime = 8 * 60 * 60 * 1000;

app.disable('x-powered-by');
app.use((_request, response, next) => {
  response.set('X-Content-Type-Options', 'nosniff');
  next();
});

function sessionToken(request) {
  const key = 'onedmd_session=';
  const cookie = (request.get('Cookie') || '').split(';')
    .map(part => part.trim()).find(part => part.startsWith(key));
  return cookie?.slice(key.length) || '';
}

function requireAdmin(request, response, next) {
  response.set('Cache-Control', 'no-store');
  const token = sessionToken(request);
  if (sessions.get(token) > Date.now()) return next();
  sessions.delete(token);
  if (/^\/admin\/?$/i.test(request.path)) return response.redirect('/login');
  return response.status(401).json({ error: 'Sign in again to continue.' });
}

const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  path: '/',
  secure: hosted || [...configuredOrigins()].some(origin => origin.startsWith('https:'))
};

app.get('/login', (_request, response) => {
  response.set('Cache-Control', 'no-store');
  response.sendFile(join(root, 'login.html'));
});

app.post('/login', express.urlencoded({ extended: false, limit: '4kb' }), (request, response) => {
  if (!allowedOrigin(request)) return response.sendStatus(403);
  const submitted = request.body?.password;
  if (request.body?.username !== username || typeof submitted !== 'string' ||
      !timingSafeEqual(hash(submitted), expectedPassword)) {
    return response.redirect(303, '/login?error=1');
  }

  const now = Date.now();
  for (const [token, expires] of sessions) {
    if (expires <= now) sessions.delete(token);
  }
  sessions.delete(sessionToken(request));
  if (sessions.size >= 20) sessions.delete(sessions.keys().next().value);

  const token = randomBytes(32).toString('hex');
  sessions.set(token, now + lifetime);
  response.cookie('onedmd_session', token, { ...cookieOptions, maxAge: lifetime });
  return response.redirect(303, '/admin');
});

app.post('/logout', (request, response) => {
  if (!allowedOrigin(request)) return response.sendStatus(403);
  sessions.delete(sessionToken(request));
  response.clearCookie('onedmd_session', cookieOptions);
  return response.redirect(303, '/login');
});

function requireSameOrigin(request, response, next) {
  if (!allowedOrigin(request) || !request.is('application/json')) {
    return response.status(403).json({ error: `Open the editor at ${publicSite()}/admin.` });
  }

  next();
}

function readProjects() {
  try {
    return JSON.parse(readFileSync(dataFile, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function writeProjects(projects) {
  mkdirSync(dataFolder, { recursive: true });
  writeFileSync(tempFile, JSON.stringify(projects), { mode: 0o600 });
  renameSync(tempFile, dataFile);
}

function readEstimates() {
  try {
    return JSON.parse(readFileSync(estimatesFile, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function writeEstimates(estimates) {
  mkdirSync(dataFolder, { recursive: true });
  writeFileSync(estimatesTemp, JSON.stringify(estimates), { mode: 0o600 });
  renameSync(estimatesTemp, estimatesFile);
}

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

const estimateHits = new Map();

function tooManyEstimates(request) {
  const ip = request.ip || request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (estimateHits.get(ip) || []).filter(time => now - time < 60 * 60 * 1000);
  if (recent.length >= 8) {
    estimateHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  estimateHits.set(ip, recent);
  return false;
}

function displayProject(project) {
  return {
    id: project.id,
    title: project.title,
    videoUrl: project.videoUrl,
    imageUrl: project.photo ? `/project-images/${project.id}` : ''
  };
}

function validateVideoUrl(value) {
  if (!value) return '';
  const url = new URL(value);
  const hosts = ['www.tiktok.com', 'tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'];

  if (url.protocol !== 'https:' || !hosts.includes(url.hostname) ||
      url.username || url.password || url.port) {
    throw new Error('Enter a valid TikTok video link.');
  }

  if (['www.tiktok.com', 'tiktok.com'].includes(url.hostname)) {
    const isVideo = /^\/@[\w.-]+\/video\/\d+\/?$/.test(url.pathname);
    const isShareLink = /^\/t\/[\w-]+\/?$/.test(url.pathname);
    if (!isVideo && !isShareLink) {
      throw new Error('Copy the link from an individual TikTok video.');
    }
  } else if (!/^\/[\w-]+\/?$/.test(url.pathname)) {
    throw new Error('Enter a valid TikTok video link.');
  }

  return url.href;
}

function validatePhoto(value) {
  const match = value.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) throw new Error('Choose a JPG, PNG, or WebP photo.');

  const [, type, data] = match;
  const bytes = Buffer.from(data, 'base64');

  const valid = {
    jpeg: bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
    png: bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    webp: bytes.toString('ascii', 0, 4) === 'RIFF' &&
          bytes.toString('ascii', 8, 12) === 'WEBP'
  };

  if (!valid[type] || bytes.length > 4 * 1024 * 1024) {
    throw new Error('Choose a valid JPG, PNG, or WebP under 4 MB.');
  }

  return { type, data };
}

app.get('/', (_request, response) => {
  response.set('Cache-Control', 'no-store');
  response.sendFile(join(root, 'index.html'));
});
app.get('/services', (_request, response) => {
  response.set('Cache-Control', 'no-store');
  response.sendFile(join(root, 'services.html'));
});
app.get('/our-work', (_request, response) => {
  response.set('Cache-Control', 'no-store');
  response.sendFile(join(root, 'our-work.html'));
});
app.get('/style.css', (_request, response) => {
  response.set('Cache-Control', 'no-store');
  response.sendFile(join(root, 'style.css'));
});
app.get('/site.js', (_request, response) => {
  response.set('Cache-Control', 'no-store');
  response.type('application/javascript');
  response.sendFile(join(root, 'site.js'));
});
app.get('/robots.txt', (_request, response) => {
  response.type('text/plain');
  response.sendFile(join(root, 'robots.txt'));
});
app.get('/sitemap.xml', (_request, response) => {
  response.type('application/xml');
  response.sendFile(join(root, 'sitemap.xml'));
});
app.use('/media', express.static(join(root, 'media')));
app.get('/admin', requireAdmin, (_request, response) => {
  response.sendFile(join(root, 'admin.html'));
});

app.get('/api/gallery', (_request, response) => {
  response.set('Cache-Control', 'no-store');
  response.sendFile(join(root, 'gallery.json'));
});

app.get('/api/projects', (_request, response) => {
  response.set('Cache-Control', 'no-store');
  response.json(readProjects().map(displayProject));
});

app.get('/project-images/:id', (request, response) => {
  const project = readProjects().find(item => item.id === request.params.id);
  if (!project?.photo) return response.sendStatus(404);

  response.set('Cache-Control', 'no-store');
  response.type(`image/${project.photo.type}`);
  response.send(Buffer.from(project.photo.data, 'base64'));
});

const json = express.json({ limit: '6mb' });

app.get('/api/admin/projects', requireAdmin, (_request, response) => {
  response.json(readProjects().map(displayProject));
});

app.post('/api/admin/projects', requireAdmin, requireSameOrigin, json, (request, response) => {
  const { id, title, videoUrl, photo } = request.body || {};
  const name = typeof title === 'string' ? title.trim() : '';

  if (!name || name.length > 100) {
    return response.status(400).json({ error: 'Enter a title of up to 100 characters.' });
  }

  const projects = readProjects();
  const index = projects.findIndex(project => project.id === id);
  if (id && index === -1) {
    return response.status(404).json({ error: 'Project not found.' });
  }

  if (index === -1 && projects.length >= 30) {
    return response.status(400).json({ error: 'The editor can hold up to 30 projects.' });
  }

  let link;
  let image;

  try {
    link = validateVideoUrl(typeof videoUrl === 'string' ? videoUrl.trim() : '');
    image = photo ? validatePhoto(photo) : projects[index]?.photo || null;
  } catch (error) {
    const message = error.code === 'ERR_INVALID_URL' ? 'Enter a valid TikTok link.' : error.message;
    return response.status(400).json({ error: message });
  }

  if (!link && !image) {
    return response.status(400).json({ error: 'Add a photo or a TikTok video link.' });
  }

  const project = { id: id || randomUUID(), title: name, videoUrl: link, photo: image };
  if (index === -1) projects.unshift(project);
  else projects[index] = project;

  writeProjects(projects);
  response.json({ ok: true });
});

app.post('/api/estimates', requireSameOrigin, express.json({ limit: '32kb' }), async (request, response) => {
  if (tooManyEstimates(request)) {
    return response.status(429).json({ error: 'Please wait before sending another request.' });
  }

  const body = request.body || {};
  if (cleanText(body.companyWebsite, 200)) {
    return response.json({ ok: true });
  }

  const name = cleanText(body.name, 80);
  const phone = cleanText(body.phone, 30);
  const city = cleanText(body.city, 80);
  const jobType = cleanText(body.jobType, 80);
  const details = cleanText(body.details, 1000);

  if (!name || !phone) {
    return response.status(400).json({ error: 'Enter your name and phone number.' });
  }

  const estimates = readEstimates();
  estimates.unshift({
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    name,
    phone,
    city,
    jobType,
    details
  });
  writeEstimates(estimates.slice(0, 100));

  let emailed = false;
  try {
    const emailResponse = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(inbox)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: publicSite(),
        Referer: `${publicSite()}/`
      },
      body: JSON.stringify({
        _subject: `New 1DMD estimate request from ${name}`,
        _template: 'table',
        _captcha: 'false',
        name,
        phone,
        city: city || 'Not provided',
        jobType: jobType || 'Not provided',
        details: details || 'No details provided',
        source: `${publicSite()}/#contact`
      })
    });
    const emailResult = await emailResponse.json().catch(() => ({}));
    emailed = emailResponse.ok && String(emailResult.success) === 'true';
    if (!emailed) {
      console.error('Estimate email was not accepted:', emailResponse.status, emailResult);
    }
  } catch (error) {
    console.error('Could not email the estimate request:', error);
  }

  response.json({
    ok: true,
    emailed,
    message: emailed
      ? 'Request sent. Luis will contact you soon.'
      : 'Request saved. If email delivery is still activating, Luis can also see it after signing in.'
  });
});

app.get('/api/admin/estimates', requireAdmin, (_request, response) => {
  response.json(readEstimates());
});

app.delete('/api/admin/projects', requireAdmin, requireSameOrigin, json, (request, response) => {
  const projects = readProjects();
  const index = projects.findIndex(project => project.id === request.body?.id);

  if (index === -1) return response.status(404).json({ error: 'Project not found.' });

  projects.splice(index, 1);
  writeProjects(projects);
  response.json({ ok: true });
});

app.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ error: 'Choose a photo under 4 MB.' });
  }
  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ error: 'Could not read the project details.' });
  }
  console.error(error);
  response.status(500).json({ error: 'Something went wrong. Please try again.' });
});

app.listen(port, host, () => {
  console.log(`Website: ${publicSite()}`);
  console.log(`Owner login: ${publicSite()}/login`);
});
