try {
  var s = localStorage.getItem("color-scheme");
  if (s === "light" || s === "dark") {
    document.querySelector('meta[name="color-scheme"]').content = s;
  } else if (location.hostname.endsWith(".onion")) {
    document.querySelector('meta[name="color-scheme"]').content = "dark";
  }
} catch (e) {}
