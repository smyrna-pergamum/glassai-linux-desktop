/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./ui/**/*.html", "./ui/js/**/*.js"],
  darkMode: ["class", ".theme-dark"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Inter Variable'", "Inter", "Cantarell", "Noto Sans", "sans-serif"],
      },
    },
  },
  plugins: [],
};
