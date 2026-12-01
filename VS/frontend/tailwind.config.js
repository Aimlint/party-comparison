/** @type {import('tailwindcss').Config} */
export default {
  // Class-based (not 'media'/prefers-color-scheme): driven by the user's
  // own Settings > Theme choice (see src/utils/themeStore.ts), which
  // toggles a `dark` class on <html> -- not the OS setting.
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        // Purple / lavender / yellow theme. Keep in sync with
        // src/utils/theme.ts (Recharts needs raw hex).
        //
        // `brand` is the purple: sidebar, primary buttons, icon tiles.
        brand: {
          DEFAULT: "#7B4DFF",
          50: "#F4F0FF",
          100: "#EAE2FF",
          200: "#D5C6FF",
          300: "#B79EFF",
          400: "#9A75FF",
          500: "#7B4DFF",
          600: "#6A3AF0",
          700: "#5A2DD6",
          800: "#4824AD",
          900: "#371C85",
        },
        // `navy` is the ink scale: DEFAULT for headings and dark text;
        // 50-300 are lavender tints for hovers and highlights; 600-950 are
        // dark-mode surfaces (deep violet).
        navy: {
          DEFAULT: "#1E1B3A",
          50: "#F5F2FF",
          100: "#ECE7FC",
          200: "#D9D1F5",
          300: "#B6AAE3",
          400: "#8A7DC2",
          500: "#4B4373",
          600: "#3A3360",
          700: "#2E2850", // dark-mode borders; strong light-mode labels
          800: "#252043",
          900: "#1C1835", // dark-mode cards / sidebar
          950: "#141127", // dark-mode page
        },
        // The yellow accent: active menu item, highlight buttons.
        gold: {
          DEFAULT: "#FFD23F",
          50: "#FFFBEA",
          100: "#FFF4C4",
          200: "#FFE98A",
          300: "#FFDD5C",
          400: "#FFD84D",
          500: "#FFD23F",
          600: "#F0B800",
          700: "#8A6A00", // readable yellow-family text on light tints
          800: "#6B5200",
          900: "#4D3B00",
        },
        dark: "#1E1B3A",
        silver: "#ECE8F8",
        offwhite: "#F7F5FF",
      },
      fontFamily: {
        sans: ["Poppins", "Inter", "-apple-system", "Segoe UI", "Roboto", "Helvetica", "Arial", "sans-serif"],
      },
      boxShadow: {
        // Soft lavender-tinted shadows, as in the reference design.
        card: "0 2px 10px rgba(123, 77, 255, 0.06), 0 1px 2px rgba(30, 27, 58, 0.04)",
        "card-hover": "0 12px 30px rgba(123, 77, 255, 0.14)",
        nav: "0 1px 0 rgba(30, 27, 58, 0.06)",
        primary: "0 6px 16px rgba(123, 77, 255, 0.35)",
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.25rem",
      },
      transitionTimingFunction: {
        smooth: "cubic-bezier(0.4, 0, 0.2, 1)",
      },
    },
  },
  plugins: [],
};
