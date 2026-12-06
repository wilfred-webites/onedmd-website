(() => {
  const header = document.querySelector('.site-header');
  const menu = document.querySelector('.menu');
  const closeMenu = () => menu?.setAttribute('aria-expanded', 'false');

  const onScroll = () => header?.classList.toggle('is-scrolled', window.scrollY > 12);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  menu?.addEventListener('click', () => {
    const open = menu.getAttribute('aria-expanded') === 'true';
    menu.setAttribute('aria-expanded', String(!open));
  });

  document.querySelectorAll('#site-nav a').forEach(link => {
    link.addEventListener('click', closeMenu);
  });

  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeMenu();
      document.querySelector('#lightbox')?.close();
    }
  });

  const lightbox = document.querySelector('#lightbox');
  const lightboxImage = document.querySelector('#lightbox-image');
  const lightboxCaption = document.querySelector('#lightbox-caption');
  const lightboxClose = document.querySelector('#lightbox-close');

  lightboxClose?.addEventListener('click', () => lightbox?.close());
  lightbox?.addEventListener('click', event => {
    if (event.target === lightbox) lightbox.close();
  });

  document.addEventListener('click', event => {
    const trigger = event.target.closest('[data-lightbox]');
    if (!trigger || !lightbox || !lightboxImage) return;
    event.preventDefault();
    lightboxImage.src = trigger.getAttribute('href') || trigger.dataset.lightbox || '';
    lightboxImage.alt = trigger.getAttribute('data-alt') || trigger.querySelector('img')?.alt || '';
    if (lightboxCaption) {
      lightboxCaption.textContent = trigger.getAttribute('data-caption') || '';
    }
    lightbox.showModal();
  });

  window.OneDmdGallery = {
    async load() {
      if (location.protocol === 'file:') return { categories: [], projects: [] };
      const response = await fetch('/api/gallery');
      if (!response.ok) return { categories: [], projects: [] };
      return response.json();
    },

    renderFeatured(target, projects, limit = 6) {
      if (!target) return;
      const featured = projects.filter(project => project.featured && project.images?.length).slice(0, limit);
      for (const project of featured) {
        target.append(this.createPhotoCard(project));
      }
    },

    renderProjects(target, projects, category = 'all') {
      if (!target) return;
      target.replaceChildren();
      const filtered = category === 'all'
        ? projects
        : projects.filter(project => project.category === category);

      if (!filtered.length) {
        const empty = document.createElement('p');
        empty.className = 'gallery-empty';
        empty.textContent = category === 'all'
          ? 'Project photographs will appear here as completed jobs are added. Job videos from recent work are shown below.'
          : `No photographs in ${category} yet. Check back soon or request an estimate for your project.`;
        target.append(empty);
        return;
      }

      for (const project of filtered) {
        target.append(this.createPhotoCard(project, true));
      }
      this.bindSliders(target);
    },

    renderBeforeAfterSliders(target, projects, options = {}) {
      if (!target) return;
      target.replaceChildren();
      let pairs = (projects || []).filter(project => project.beforeAfter?.before && project.beforeAfter?.after);
      if (options.featuredOnly) pairs = pairs.filter(project => project.featured);
      if (options.limit) pairs = pairs.slice(0, options.limit);
      if (!pairs.length) {
        target.hidden = true;
        return;
      }
      target.hidden = false;
      for (const project of pairs) {
        const card = document.createElement('article');
        card.className = 'card ba-card';
        const heading = document.createElement('div');
        heading.className = 'ba-card-copy';
        const title = document.createElement('h3');
        title.textContent = project.title || 'Before & after';
        const meta = document.createElement('p');
        meta.textContent = [project.category, project.location].filter(Boolean).join(' · ')
          || 'Drag the slider to compare before and after.';
        heading.append(title, meta);
        card.append(heading, this.createSlider(project));
        target.append(card);
      }
      this.bindSliders(target);
    },

    createSlider(project) {
      const before = project.beforeAfter.before;
      const after = project.beforeAfter.after;
      const slider = document.createElement('div');
      slider.className = 'ba-slider';
      slider.style.setProperty('--pos', '50%');
      slider.innerHTML = `
        <img class="ba-after" src="${after}" alt="${project.title || 'Project'} after" loading="lazy" decoding="async">
        <img class="ba-before" src="${before}" alt="${project.title || 'Project'} before" loading="lazy" decoding="async">
        <div class="ba-handle" aria-hidden="true"><span></span></div>
        <span class="ba-label ba-label-before">Before</span>
        <span class="ba-label ba-label-after">After</span>
        <input class="ba-range" type="range" min="0" max="100" value="50" aria-label="Compare before and after for ${project.title || 'this project'}">
      `;
      return slider;
    },

    bindSliders(root = document) {
      root.querySelectorAll('.ba-slider').forEach(slider => {
        if (slider.dataset.bound === 'true') return;
        slider.dataset.bound = 'true';
        const range = slider.querySelector('.ba-range');
        const setPos = value => {
          const percent = Math.max(0, Math.min(100, Number(value)));
          slider.style.setProperty('--pos', `${percent}%`);
          if (range) range.value = String(percent);
        };
        range?.addEventListener('input', () => setPos(range.value));

        let dragging = false;
        const move = event => {
          if (!dragging) return;
          const point = event.touches ? event.touches[0] : event;
          const box = slider.getBoundingClientRect();
          setPos(((point.clientX - box.left) / box.width) * 100);
        };
        const stop = () => { dragging = false; };

        slider.addEventListener('pointerdown', event => {
          if (event.target === range) return;
          dragging = true;
          slider.setPointerCapture?.(event.pointerId);
          move(event);
        });
        slider.addEventListener('pointermove', move);
        slider.addEventListener('pointerup', stop);
        slider.addEventListener('pointercancel', stop);
      });
    },

    createPhotoCard(project, detailed = false) {
      const card = document.createElement('article');
      card.className = 'card project-card gallery-card';
      card.dataset.category = project.category || '';

      if (detailed && project.beforeAfter?.before && project.beforeAfter?.after) {
        card.append(this.createSlider(project));
      } else {
        const cover = project.images?.[0];
        if (cover) {
          const link = document.createElement('a');
          link.href = cover;
          link.dataset.lightbox = cover;
          link.dataset.alt = project.title || 'Completed project';
          link.dataset.caption = [project.title, project.location, project.category].filter(Boolean).join(' · ');
          link.setAttribute('aria-label', `View larger photo of ${project.title || 'completed project'}`);

          const image = document.createElement('img');
          image.src = cover;
          image.alt = project.title || 'Completed 1DMD project';
          image.loading = 'lazy';
          image.decoding = 'async';
          link.append(image);
          card.append(link);
        }
      }

      if (project.title) {
        const title = document.createElement('h3');
        title.textContent = project.title;
        card.append(title);
      }

      if (detailed) {
        const meta = document.createElement('p');
        meta.className = 'gallery-meta';
        meta.textContent = [project.category, project.location].filter(Boolean).join(' · ');
        if (meta.textContent) card.append(meta);

        if (project.images?.length > 1) {
          const thumbs = document.createElement('div');
          thumbs.className = 'gallery-thumbs';
          for (const [index, src] of project.images.entries()) {
            const thumb = document.createElement('a');
            thumb.href = src;
            thumb.dataset.lightbox = src;
            thumb.dataset.alt = `${project.title || 'Project'} photo ${index + 1}`;
            thumb.dataset.caption = [project.title, project.location].filter(Boolean).join(' · ');
            const image = document.createElement('img');
            image.src = src;
            image.alt = '';
            image.loading = 'lazy';
            image.decoding = 'async';
            thumb.append(image);
            thumbs.append(thumb);
          }
          card.append(thumbs);
        }
      }

      return card;
    }
  };
})();
