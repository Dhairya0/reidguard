// Mounts the pharmacy's assistant. Boots the browser runtime in the page's assistant section.
// Based on the agentify-website skill's template, without irreversible actions: this site
// has none, so it needs no confirmation dialogs.

const status = () => document.querySelector("#assistant-status");

async function start() {
  const base = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("./runtime/index.js");
    const booted = await boot("#agent-app", {
      originUrl: base,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href,
    });
    const needsKey = !booted.engine.mockLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
    status().textContent = needsKey
      ? "The assistant needs your AI provider key. Add it in AI model settings below."
      : "The assistant is connected.";
  } catch (error) {
    status().textContent = "The assistant could not load. The opening hours and delivery areas above still apply.";
    console.error("Assistant startup failed", error);
  }
}

start();
