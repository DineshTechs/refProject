// Tailwind CSS through PostCSS works with both bundlers (Turbopack in dev,
// Webpack for the committed production build).
const config = {
  plugins: { "@tailwindcss/postcss": {} },
};

export default config;
