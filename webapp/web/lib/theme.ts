export const THEME_KEY = 'pp-theme';

/** Runs before first paint (see app/layout.tsx) so a saved dark theme applies without a flash. */
export const THEME_SCRIPT = `try{if(localStorage.getItem('${THEME_KEY}')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}`;
