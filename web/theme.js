// Night mode, set before the page paints so it never flashes light. The switch is in the header.
try {
  if (localStorage.getItem("stubb.theme") === "dark") {
    document.documentElement.dataset.theme = "dark";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#141310");
  }
} catch { /* storage blocked: stay in day mode */ }
