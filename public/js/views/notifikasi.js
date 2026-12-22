import { api } from '../api.js';
import { esc, formatDateTimeWib } from '../format.js';
import { emptyStateHtml } from '../icons.js';

export async function openNotifikasiModal(ctx) {
  let res;
  try {
    res = await api.get('/api/notifikasi');
    ctx.updateNotifBadge(res.unread_count);
  } catch (err) {
    return ctx.toast(err.message, 'error');
  }

  const modal = ctx.openModal({
    title: `Notifikasi (${res.unread_count} belum dibaca)`,
    maxWidth: '520px',
    bodyHtml: `
      <div class="row-between mb-3">
        <span class="text-sm text-muted">Peringatan stok menipis & habis</span>
        ${res.unread_count > 0 ? '<button type="button" class="btn btn-sm btn-soft" id="nf-read-all">Tandai Semua Dibaca</button>' : ''}
      </div>
      <div id="nf-list">
        ${
          res.items.length === 0
            ? emptyStateHtml({
                icon: 'bell',
                title: 'Belum ada notifikasi',
                desc: 'Seluruh persediaan dalam kondisi aman. Anda akan diberitahu saat stok menipis atau habis.',
              })
            : `<div class="item-list">${res.items
                .map(
                  (n, i) => `
                  <div class="item-row stagger" style="--i:${Math.min(i, 6)}; ${n.status_baca ? 'opacity:0.72;' : 'background:var(--warning-bg); border-color:var(--warning-border);'}">
                    <div class="item-main">
                      <div class="item-name">
                        ${esc(n.judul)}
                        ${!n.status_baca ? `<span class="badge ${n.jenis_notifikasi === 'stok_habis' ? 'badge-red badge-pulse-danger' : 'badge-orange badge-pulse-warn'}">Baru</span>` : ''}
                      </div>
                      <div class="text-sm mt-2">${esc(n.pesan)}</div>
                      <div class="text-sm text-muted mt-2">${esc(formatDateTimeWib(n.created_at))}</div>
                    </div>
                    ${!n.status_baca ? `<button type="button" class="btn btn-sm btn-secondary" data-read="${n.id_notifikasi}">Tandai Dibaca</button>` : ''}
                  </div>
                `
                )
                .join('')}</div>`
        }
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="nf-close">Tutup</button>
        <button type="button" class="btn btn-primary" id="nf-goto-stok">Buka Pantau Stok</button>
      </div>
    `,
  });

  modal.el.querySelector('#nf-close').addEventListener('click', modal.close);
  modal.el.querySelector('#nf-goto-stok').addEventListener('click', () => {
    modal.close();
    ctx.navigate('pantau-stok');
  });

  const btnAll = modal.el.querySelector('#nf-read-all');
  if (btnAll) {
    btnAll.addEventListener('click', async () => {
      try {
        await api.post('/api/notifikasi/read-all', {});
        ctx.updateNotifBadge(0);
        modal.close();
        ctx.toast('Semua notifikasi ditandai sudah dibaca.', 'success');
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });
  }

  modal.el.querySelectorAll('[data-read]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api.post(`/api/notifikasi/${btn.dataset.read}/read`, {});
        modal.close();
        openNotifikasiModal(ctx);
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    });
  });
}
