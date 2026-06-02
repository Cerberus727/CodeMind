/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "#0A0A0A",
        panel: "#111111",
        card: "#161616",
        border: "#262626",
        primary: "#00FF88",
        secondary: "#00CC6A",
        text: "#E5E5E5",
        mutedText: "#888888",
        codeBg: "#0F1115",
        success: "#00FF88",
        error: "#FF5F5F",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "Fira Code", "monospace"],
      },
    },
  },
  plugins: [],
}
