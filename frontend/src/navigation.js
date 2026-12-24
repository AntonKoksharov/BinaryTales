// Переход в раздел из уведомления: сначала запоминаем, что выделить, потом открываем вкладку.
// Раздел при отрисовке забирает запись через takePending().
let pending = null;

export function setPending(page, data) {
  pending = { page, ...data };
}

export function takePending(page) {
  if (!pending || pending.page !== page) return null;
  const value = pending;
  pending = null;
  return value;
}

// Если id уведомления не привёл к разделу (например, нет вкладки), ничего не держим
export function clearPending() {
  pending = null;
}
