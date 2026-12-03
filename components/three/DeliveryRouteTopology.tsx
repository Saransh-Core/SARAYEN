'use client';

import { ArrowRight, ChevronDown, ChevronUp, MapPin } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getWebGLCapabilities } from '../../lib/three/webglGuard';
import type { RouteStopNode } from './DeliveryRouteScene';

const DeliveryRouteScene = dynamic(() => import('./DeliveryRouteScene'), { ssr: false });

interface Props {
  stops: RouteStopNode[];
  title?: string;
}

export function DeliveryRouteTopology({ stops, title = 'Live Dispatch & Route Topology' }: Props) {
  const router = useRouter();
  const [use3D, setUse3D] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [hovered, setHovered] = useState<RouteStopNode | null>(null);

  useEffect(() => {
    const caps = getWebGLCapabilities();
    setUse3D(caps.supported && !caps.isMobileViewport && !caps.isLowPower && !caps.prefersReducedMotion);
  }, []);

  if (stops.length === 0) return null;

  const transitCount = stops.filter((s) => s.status === 'out_for_delivery').length;
  const doneCount = stops.filter((s) => s.status === 'delivered').length;
  const alertCount = stops.filter((s) => s.status === 'discrepancy' || s.status === 'ready').length;

  return (
    <section className="stage-3d-wrap" aria-label={title}>
      <div className="stage-3d-header">
        <div className="stage-3d-heading">
          <span className="stage-3d-eyebrow">3D Route Visualization</span>
          <h2 className="stage-3d-title">{title}</h2>
        </div>
        <div className="stage-3d-controls">
          <button
            type="button"
            className="stage-3d-btn"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
            {expanded ? 'Collapse route view' : 'Expand 3D route'}
          </button>
        </div>
      </div>

      {expanded && (
        use3D ? (
          <div className="stage-3d-viewport compact" data-ready={sceneReady ? '1' : '0'}>
            {!sceneReady && (
              <div className="stage-3d-loading" aria-live="polite">
                <span>Initializing 3D route topology…</span>
              </div>
            )}
            <DeliveryRouteScene
              stops={stops}
              onHoverStop={setHovered}
              onSelectStop={(stop) => router.push(stop.href)}
              onReady={() => setSceneReady(true)}
            />

            <div className="stage-3d-dock">
              <div className="stage-3d-legend">
                <span>
                  <i className="legend-swatch teal" aria-hidden />
                  On the road ({transitCount})
                </span>
                <span>
                  <i className="legend-swatch ice" aria-hidden />
                  Delivered ({doneCount})
                </span>
                <span>
                  <i className="legend-swatch terracotta" aria-hidden />
                  Ready / Issue ({alertCount})
                </span>
              </div>

              <div className="stage-3d-inspect">
                {hovered ? (
                  <>
                    <MapPin size={14} aria-hidden />
                    <strong>{hovered.retailerName}</strong>
                    <span className="mono">{hovered.orderId}</span>
                    <span>· {hovered.area}</span>
                    <button
                      type="button"
                      className="stage-3d-btn is-active"
                      onClick={() => router.push(hovered.href)}
                    >
                      Open stop <ArrowRight size={13} aria-hidden />
                    </button>
                  </>
                ) : (
                  <span>Drag to orbit · Click any stop tower to open delivery details</span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="stage-3d-fallback">
            <div className="fallback-bay-grid">
              {stops.slice(0, 6).map((stop) => (
                <button
                  key={stop.orderId}
                  type="button"
                  className={`fallback-bay ${stop.status === 'discrepancy' || stop.status === 'ready' ? 'is-low' : ''}`}
                  onClick={() => router.push(stop.href)}
                >
                  <strong>{stop.retailerName}</strong>
                  <small>
                    {stop.orderId} · {stop.area} · {stop.status.replaceAll('_', ' ')}
                  </small>
                </button>
              ))}
            </div>
          </div>
        )
      )}
    </section>
  );
}
