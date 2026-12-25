import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { t, useLang } from '../lib/i18n';
import { useDark } from '../lib/prefs';
import { addLocalLayers, removeMap, type LocalLayers } from '../lib/localMap';

/** Map drawn only from layers on the ResQNet server. `draw` fills one overlay group and is repeated when `deps`, the language or the colour mode change. `children` float over it. */
export default function LocalMap({
  label,
  center,
  zoom,
  chennai,
  still,
  bare,
  photo = true,
  className = 'h-[26rem]',
  draw,
  deps,
  children,
}: {
  label: string;
  center: [number, number];
  zoom: number;
  chennai?: boolean;
  still?: boolean;
  bare?: boolean;
  photo?: boolean;
  className?: string;
  draw?: (g: L.LayerGroup, m: L.Map) => void;
  deps: unknown[];
  children?: React.ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const m = useRef<L.Map | null>(null);
  const g = useRef<L.LayerGroup | null>(null);
  const [st, setSt] = useState<'loading' | 'local' | 'none'>('loading');
  const [pic, setPic] = useState<LocalLayers | null>(null);
  const dark = useDark(),
    lang = useLang();
  useEffect(() => {
    const x = L.map(el.current!, {
      center,
      zoom,
      minZoom: 5,
      maxZoom: 18,
      preferCanvas: true,
      scrollWheelZoom: false,
      zoomControl: false,
      ...(still ? { dragging: false, keyboard: false, doubleClickZoom: false, touchZoom: false } : {}),
    });
    m.current = x;
    g.current = L.layerGroup().addTo(x);
    x.attributionControl.setPrefix(false); // its link must not be focusable inside a still picture
    if (!still) {
      L.control.zoom({ position: 'bottomright' }).addTo(x);
      x.on('focus', () => x.scrollWheelZoom.enable());
      x.on('blur', () => x.scrollWheelZoom.disable());
    } // the wheel scrolls the page until the map is in use
    addLocalLayers(x, chennai).then(
      p => {
        if (m.current === x) {
          setPic(p);
          setSt('local');
        }
      },
      () => m.current === x && setSt('none'),
    );
    return () => {
      m.current = null;
      removeMap(x);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    pic?.show(photo);
  }, [pic, photo]);
  useEffect(() => {
    if (g.current && m.current) {
      g.current.clearLayers();
      draw?.(g.current, m.current);
    }
  }, [dark, lang, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <div className="relative isolate">
        <div
          ref={el}
          role={still ? 'img' : 'application'}
          aria-label={label}
          className={`w-full border border-op-border ${className}`}
        />
        {children}
      </div>
      <p
        role="status"
        className={bare ? 'sr-only' : 'mt-1.5 text-xs text-text-muted'}
        data-testid="local-map-status"
      >
        {st === 'loading' ? (
          t('Loading map layers…')
        ) : st === 'local' ? (
          <>
            {t('Map drawn from layers stored on this server.')}
            {pic?.date && photo && ` ${t('Satellite photo taken on {0}, not live.', [pic.date])}`}
          </>
        ) : (
          t('Map layers are not installed on this server. Records are drawn without a background.')
        )}
      </p>
    </div>
  );
}
