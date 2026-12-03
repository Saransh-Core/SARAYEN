'use client';

import { Boxes, ChevronDown, ChevronUp, Eye } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import type { Product } from '../../lib/domain/types';
import { formatINR, qtyLabel } from '../../lib/format';
import { getWebGLCapabilities } from '../../lib/three/webglGuard';
import type { TwinViewPreset } from './WarehouseStockScene';

const WarehouseStockScene = dynamic(() => import('./WarehouseStockScene'), { ssr: false });

interface Props {
  products: Product[];
  activeOrdersCount: number;
  eyebrow: string;
  title: string;
  selectedProductId?: string | null;
  onSelectProduct?: (product: Product) => void;
  compact?: boolean;
}

export function WarehouseDigitalTwin({
  products,
  activeOrdersCount,
  eyebrow,
  title,
  selectedProductId = null,
  onSelectProduct,
  compact = false,
}: Props) {
  const [use3D, setUse3D] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [preset, setPreset] = useState<TwinViewPreset>('overview');
  const [hovered, setHovered] = useState<Product | null>(null);

  useEffect(() => {
    const caps = getWebGLCapabilities();
    setUse3D(caps.supported && !caps.isMobileViewport && !caps.isLowPower && !caps.prefersReducedMotion);
  }, []);

  const lowCount = products.filter((p) => p.stock < p.reorderLevel).length;
  const inspected = hovered ?? products.find((p) => p.id === selectedProductId) ?? null;

  return (
    <section className="stage-3d-wrap" aria-label={title}>
      <div className="stage-3d-header">
        <div className="stage-3d-heading">
          <span className="stage-3d-eyebrow">{eyebrow}</span>
          <h2 className="stage-3d-title">{title}</h2>
        </div>

        <div className="stage-3d-controls">
          {use3D && expanded && (
            <>
              <button
                type="button"
                className={`stage-3d-btn ${preset === 'overview' ? 'is-active' : ''}`}
                onClick={() => setPreset('overview')}
              >
                Overview
              </button>
              <button
                type="button"
                className={`stage-3d-btn ${preset === 'aisle' ? 'is-active' : ''}`}
                onClick={() => setPreset('aisle')}
              >
                Stock Aisles
              </button>
              <button
                type="button"
                className={`stage-3d-btn ${preset === 'dispatch' ? 'is-active' : ''}`}
                onClick={() => setPreset('dispatch')}
              >
                Dispatch Belt
              </button>
            </>
          )}
          <button
            type="button"
            className="stage-3d-btn"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
            {expanded ? 'Collapse view' : 'Expand 3D view'}
          </button>
        </div>
      </div>

      {expanded && (
        use3D ? (
          <div className={`stage-3d-viewport ${compact ? 'compact' : ''}`} data-ready={sceneReady ? '1' : '0'}>
            {!sceneReady && (
              <div className="stage-3d-loading" aria-live="polite">
                <span>Initializing 3D warehouse floor…</span>
              </div>
            )}
            <WarehouseStockScene
              products={products}
              activeOrdersCount={activeOrdersCount}
              viewPreset={preset}
              selectedProductId={selectedProductId}
              onHoverProduct={setHovered}
              onSelectProduct={(p) => onSelectProduct?.(p)}
              onReady={() => setSceneReady(true)}
            />

            <div className="stage-3d-dock">
              <div className="stage-3d-legend">
                <span>
                  <i className="legend-swatch teal" aria-hidden />
                  Nominal ({products.length - lowCount})
                </span>
                <span>
                  <i className="legend-swatch terracotta" aria-hidden />
                  Below reorder ({lowCount})
                </span>
                <span>
                  <i className="legend-swatch ice" aria-hidden />
                  Active orders ({activeOrdersCount})
                </span>
              </div>

              <div className="stage-3d-inspect">
                {inspected ? (
                  <>
                    <Boxes size={14} aria-hidden />
                    <strong>{inspected.name}</strong>
                    <span className="mono">{qtyLabel(inspected.stock, inspected.unit)}</span>
                    <span>·</span>
                    <span className="mono">{formatINR(inspected.price)}</span>
                    {onSelectProduct && (
                      <button
                        type="button"
                        className="stage-3d-btn is-active"
                        onClick={() => onSelectProduct(inspected)}
                      >
                        <Eye size={13} aria-hidden />
                        Inspect
                      </button>
                    )}
                  </>
                ) : (
                  <span>Drag to orbit · Click any 3D rack bay to inspect stock</span>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Crisp 2D architectural bay map fallback for mobile / low-power / reduced motion */
          <div className="stage-3d-fallback">
            <div className="fallback-bay-grid">
              {products.slice(0, 8).map((p) => {
                const isLow = p.stock < p.reorderLevel;
                const pct = Math.min(100, Math.round((p.stock / Math.max(p.reorderLevel * 3, 15)) * 100));
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`fallback-bay ${isLow ? 'is-low' : ''}`}
                    onClick={() => onSelectProduct?.(p)}
                  >
                    <strong>{p.name}</strong>
                    <div className="fallback-bay-bar">
                      <i style={{ width: `${pct}%` }} />
                    </div>
                    <small>
                      {qtyLabel(p.stock, p.unit)} · {isLow ? 'Low stock' : 'Healthy'}
                    </small>
                  </button>
                );
              })}
            </div>
          </div>
        )
      )}
    </section>
  );
}
