import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#f4efe6",
        "paper-soft": "#f8f4ec",
        ink: "#1e1b16",
        body: "#4a4640",
        line: "#d6cec0",
        clay: "#b14d2c",
        "clay-dark": "#9f4021",
        olive: "#2f4a2b",
        track: "#e2dacb",
      },
      fontFamily: {
        sans: ['"DM Sans"', "Segoe UI", "sans-serif"],
        display: ['"Fraunces"', "Georgia", "serif"],
      },
    },
  },
  plugins: [],
};

export default config;
