import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        forest: "#174c35",
        leaf: "#2f855a",
        cream: "#f7f8f2",
      },
    },
  },
  plugins: [],
};

export default config;
