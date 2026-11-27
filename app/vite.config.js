import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Hash routing (#/recipe/...) means no server rewrites are needed on Netlify.
export default defineConfig({
  plugins: [react()],
  base: "./",
});
