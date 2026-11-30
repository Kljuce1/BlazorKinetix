window.blazorKinetixLanguage = {
  set(language) {
    if (language !== 'en' && language !== 'es') return;
    const isDocs = /^\/(en|es)\/docs\/?$/i.test(location.pathname) || location.pathname === '/docs';
    const path = isDocs ? `/${language}/docs` : `/${language}/`;
    location.assign(path + location.search + location.hash);
  }
};
