chrome.tabs.query({ active: true }, (tabs) => {
  const activeTab = tabs.find((tab) => /^https?:\/\//i.test(tab.url || ""));
  const output = document.getElementById("active-tab");
  if (output) output.textContent = activeTab?.url || "No active website";
  document.title = `Atom Extension Popup | ${activeTab?.url || "No active website"}`;
});
