import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv } from "vite";

function copiarArquivosPWA() {
  return {
    name: "copiar-arquivos-pwa",
    apply: "build",
    closeBundle() {
      const distDir = path.resolve(process.cwd(), "dist");
      if (!fs.existsSync(distDir)) return;

      for (const arquivo of ["manifest.webmanifest", "sw.js"]) {
        const origem = path.resolve(process.cwd(), arquivo);
        if (fs.existsSync(origem)) {
          fs.copyFileSync(origem, path.join(distDir, arquivo));
        }
      }

      const iconsOrigem = path.resolve(process.cwd(), "icons");
      const iconsDestino = path.join(distDir, "icons");
      if (fs.existsSync(iconsOrigem)) {
        fs.cpSync(iconsOrigem, iconsDestino, { recursive: true });
      }

      const distIndex = path.join(distDir, "index.html");
      if (fs.existsSync(distIndex)) {
        const html = fs.readFileSync(distIndex, "utf8");
        const atualizado = html.replace(
          /href="\.\/assets\/manifest-[^"]+\.webmanifest"/g,
          'href="./manifest.webmanifest"'
        );
        if (atualizado !== html) {
          fs.writeFileSync(distIndex, atualizado, "utf8");
        }
      }

      const assetsDir = path.join(distDir, "assets");
      if (fs.existsSync(assetsDir)) {
        for (const item of fs.readdirSync(assetsDir)) {
          if (/^manifest-.*\.webmanifest$/.test(item)) {
            fs.rmSync(path.join(assetsDir, item), { force: true });
          }
        }
      }
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const supabaseTarget = env.VITE_SUPABASE_URL || "https://kvucjanmradbhoqyeomo.supabase.co";
  const proxyConfig = {
    "/supabase-proxy": {
      target: supabaseTarget,
      changeOrigin: true,
      rewrite: (p) => p.replace(/^\/supabase-proxy/, "")
    }
  };

  return {
    base: "./",
    server: {
      port: 5173,
      host: true,
      open: true,
      proxy: proxyConfig
    },
    preview: {
      port: 4173,
      host: true,
      proxy: proxyConfig
    },
    plugins: [copiarArquivosPWA()]
  };
});
