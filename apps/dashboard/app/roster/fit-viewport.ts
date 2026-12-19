// A mobile keyboard can shrink the visual viewport without resizing the layout viewport.
export function fitViewport(panel: HTMLDivElement | null) {
  const viewport = window.visualViewport;
  if (!panel || !viewport) return;
  const resize = () => {
    panel.style.setProperty('--visible-height', `${viewport.height}px`);
    panel.style.setProperty('--visible-top', `${viewport.offsetTop}px`);
  };
  resize();
  viewport.addEventListener('resize', resize);
  viewport.addEventListener('scroll', resize);
  return () => {
    viewport.removeEventListener('resize', resize);
    viewport.removeEventListener('scroll', resize);
  };
}
