/** @type {import('tailwindcss').Config} */
// Blueprint Glass tokens, shared with cyberpsyon.com, CertRx and Password
// Validator. Names are unchanged so existing utility classes keep working.
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#070C14",
        surface: "#0D1421",
        panel: "#111A2A",
        border: "#1F2C40",
        text: "#E2E8F0",
        muted: "#A9B3C4",
        dim: "#8B96A8",
        accent: "#25C2A0",
        "accent-bright": "#4FDDBF",
        "accent-deep": "#1A8870",
        amber: "#F5A623",
        danger: "#FF6B81",
        info: "#60A5FA",
      },
      fontFamily: {
        sans: ["Mona Sans", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        display: ["Mona Sans", "system-ui", "sans-serif"],
        mono: ["Martian Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      borderRadius: {
        glass: "20px",
      },
    },
  },
  plugins: [],
};
