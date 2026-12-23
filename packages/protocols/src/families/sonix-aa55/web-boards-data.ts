// Lazy-load this module so Vite can transform the static JSON import and Node can use its type.
export { default } from './web-boards.json' with { type: 'json' };
