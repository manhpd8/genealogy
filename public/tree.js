const chart = document.querySelector('[data-tree-scroll]');
if (chart) {
  let drag;
  chart.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('a, summary, button')) return;
    drag = { x: event.clientX, y: event.clientY, left: chart.scrollLeft, top: chart.scrollTop };
    chart.setPointerCapture(event.pointerId);
  });
  chart.addEventListener('pointermove', event => {
    if (!drag) return;
    chart.scrollLeft = drag.left + drag.x - event.clientX;
    chart.scrollTop = drag.top + drag.y - event.clientY;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    chart.addEventListener(type, () => { drag = undefined; });
  }
}
