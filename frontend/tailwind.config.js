const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** Colours come from CSS variables in src/styles/index.css, so light and dark share every class. */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        canvas: token("canvas"),
        surface: token("surface"),
        sunken: token("sunken"),
        ink: token("ink"),
        muted: token("muted"),
        line: token("line"),
        control: token("control"),
        brand: {
          DEFAULT: token("brand"),
          strong: token("brand-strong"),
          soft: token("brand-soft"),
          on: token("brand-on"),
          band: token("brand-band"),
        },
        navy: token("navy"),
        coral: token("coral"),
        danger: { DEFAULT: token("danger"), soft: token("danger-soft") },
        warn: { DEFAULT: token("warn"), soft: token("warn-soft") },
      },
      fontFamily: {
        sans: ["system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
        display: ["Red Hat Display", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      borderRadius: { control: "0.5rem", panel: "0.75rem" },
      boxShadow: { overlay: "0 12px 40px rgb(6 31 66 / 0.24)" },
      maxWidth: { page: "80rem", prose: "68ch" },
      screens: { xs: "390px" },
    },
  },
};
