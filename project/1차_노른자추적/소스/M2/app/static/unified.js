(() => {
  "use strict";
  const modes = ["comparison", "growth"];
  function activate(mode, focus = false) {
    if (!modes.includes(mode)) mode = "comparison";
    modes.forEach(item => {
      const active = item === mode;
      const tab = document.getElementById(item + "-tab");
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      document.getElementById(item + "-pane").hidden = !active;
      if (active && focus) tab.focus();
    });
  }
  function readMode() {
    const hash = location.hash.slice(1);
    activate(modes.includes(hash) ? hash : document.body.dataset.initialMode);
  }
  function navigate(mode, focus=false) {
    if(location.hash!=="#"+mode) history.pushState(null,"","#"+mode);
    activate(mode,focus);
  }
  modes.forEach((mode, index) => {
    const tab = document.getElementById(mode + "-tab");
    tab.addEventListener("click", () => { navigate(mode); });
    tab.addEventListener("keydown", event => {
      let next;
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") next = modes[1-index];
      if (event.key === "Home") next = modes[0];
      if (event.key === "End") next = modes[1];
      if (next) { event.preventDefault(); navigate(next,true); }
    });
  });
  window.addEventListener("hashchange", readMode);
  window.addEventListener("popstate", readMode);
  if(!modes.includes(location.hash.slice(1)))history.replaceState(null,"","#"+(document.body.dataset.initialMode||"comparison"));
  readMode();
})();
