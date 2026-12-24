function color(value, fallback) {
  return /^#[0-9a-f]{6}$/i.test(value || "") ? value : fallback;
}
function scrollbarCss(settings = {}, dark = true) {
  const accent = color(settings.accentColor, "#2acbea");
  const neutral = dark ? "#526174" : "#b5c3d1";
  return `
    @media (forced-colors: none) {
      html { scrollbar-color: auto !important; }
      html::-webkit-scrollbar { width: 9px !important; height: 9px !important; }
      html::-webkit-scrollbar-track, html::-webkit-scrollbar-corner { background: transparent !important; }
      html::-webkit-scrollbar-thumb {
        background: color-mix(in srgb, ${accent} 25%, ${neutral}) !important;
        border: 2px solid transparent !important;
        background-clip: padding-box !important;
        border-radius: 12px !important;
        min-height: 28px !important;
        min-width: 28px !important;
      }
      html::-webkit-scrollbar-thumb:hover, html::-webkit-scrollbar-thumb:active {
        background: ${accent} !important;
        background-clip: padding-box !important;
      }
      html::-webkit-scrollbar-button { display: none !important; }
    }`;
}
module.exports = { scrollbarCss };
