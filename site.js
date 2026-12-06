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
    },

    createPhotoCard(project, detailed = false) {
      const card = document.createElement('article');
      card.className = 'card project-card gallery-card';
      card.dataset.category = project.category || '';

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

        if (project.beforeAfter?.before && project.beforeAfter?.after) {
          const compare = document.createElement('div');
          compare.className = 'before-after';
          compare.append(
            this.createCompareLink(project.beforeAfter.before, `${project.title || 'Project'} before`, 'Before'),
            this.createCompareLink(project.beforeAfter.after, `${project.title || 'Project'} after`, 'After')
          );
          card.append(compare);
        }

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
    },

    createCompareLink(src, alt, label) {
      const link = document.createElement('a');
      link.href = src;
      link.dataset.lightbox = src;
      link.dataset.alt = alt;
      link.dataset.caption = label;
      const image = document.createElement('img');
      image.src = src;
      image.alt = alt;
      image.loading = 'lazy';
      image.decoding = 'async';
      const caption = document.createElement('span');
      caption.textContent = label;
      link.append(image, caption);
      return link;
    }
  };
})();
