const el = document.getElementById('bubble');
window.laowuu.onBubbleText((text) => {
  el.textContent = text;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
});
