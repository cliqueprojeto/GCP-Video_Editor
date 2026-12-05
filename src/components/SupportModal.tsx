import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, CreditCard, ExternalLink, Heart, X } from 'lucide-react';
import { Logo } from './Logo';
import { copyText, openUrl } from '../lib/platform';
import { toast, useUiStore } from '../store/uiStore';
import { useT } from '../i18n';

export const DEV_URL = 'https://www.gestaoculturalpro.com.br';
export const PIX_CODE =
  '00020126850014br.gov.bcb.pix0136e474b71b-7491-4eac-992f-632652e5a4eb0223DEV GESTAO CULTURAL PRO5204000053039865802BR5915BRUNO ALBERTINI6006BRASIL62200516ChromeExtensions63042B27';
export const STRIPE_URL = 'https://donate.stripe.com/fZu4gzeBSfhbd7451F6Ri00';

export const SupportModal: React.FC = () => {
  const { t } = useT();
  const open = useUiStore((s) => s.supportOpen);
  const close = () => useUiStore.getState().openModal('support', false);
  const [qr, setQr] = useState('');
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    if (open && !qr) {
      QRCode.toDataURL(PIX_CODE, {
        margin: 1,
        width: 440,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f1b3d', light: '#ffffff' },
      })
        .then(setQr)
        .catch(() => {});
    }
  }, [open, qr]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="sup-eyebrow" style={{ marginBottom: 0 }}>
            <Heart size={14} fill="currentColor" /> {t('support.eyebrow')}
          </div>
          <button className="icon-btn" onClick={close} aria-label={t('common.close')}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-content">
          <h2 className="sup-title">{t('support.title')}</h2>
          <p className="sup-sub">{t('support.subtitle')}</p>

          <div className="sup-dev">
            <Logo size={58} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>
                {t('app.developedBy')} Bruno Albertini
              </div>
              <button className="link-btn" onClick={() => openUrl(DEV_URL)}>
                Gestão Cultural Pro <ExternalLink size={12} />
              </button>
              <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 12 }}>
                {t('support.freeNote')}
              </p>
            </div>
          </div>

          <div className="sup-grid">
            <section className="sup-card">
              <div className="sup-label">PIX • {t('support.brazil')}</div>
              <div className="sup-qr">
                {qr ? <img src={qr} alt="QR Code PIX" /> : <span style={{ color: '#0f1b3d' }}>QR</span>}
              </div>
              <p style={{ textAlign: 'center', margin: 0, color: 'var(--text-muted)', fontSize: 12 }}>
                {t('support.scanBank')}
              </p>
              <button
                className="btn primary block"
                onClick={async () => {
                  await copyText(PIX_CODE);
                  toast(t('support.pixCopied'), 'ok');
                }}
              >
                <Copy size={15} /> {t('support.copyPix')}
              </button>
              <button className="link-btn" onClick={() => setShowCode((v) => !v)}>
                {showCode ? '▾' : '▸'} {t('support.viewPixCode')}
              </button>
              {showCode && <code className="sup-code">{PIX_CODE}</code>}
            </section>

            <section className="sup-card">
              <div className="sup-label">STRIPE • {t('support.international')}</div>
              <div className="sup-heart-box">
                <Heart size={32} />
              </div>
              <h3 style={{ margin: '4px 0 0', fontSize: 18 }}>{t('support.title')}</h3>
              <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12.5 }}>
                {t('support.stripeDesc')}
              </p>
              <button className="btn block" onClick={() => openUrl(STRIPE_URL)}>
                <CreditCard size={15} /> {t('support.contributeStripe')} <ExternalLink size={13} />
              </button>
              <button
                className="link-btn"
                onClick={async () => {
                  await copyText(STRIPE_URL);
                  toast(t('support.stripeCopied'), 'ok');
                }}
              >
                <Copy size={13} /> {t('support.copyStripe')}
              </button>
              <p style={{ marginTop: 'auto', color: 'var(--text-muted)', fontSize: 11 }}>
                {t('support.voluntary')}
              </p>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
