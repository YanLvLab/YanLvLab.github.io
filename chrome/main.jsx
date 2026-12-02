import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Glass, SegmentedControl } from "glisse";

const yll = () => window.__yll;

function useChrome() {
  const [state, setState] = useState(() => yll().state());
  useEffect(() => {
    setState(yll().state());
    return yll().subscribe(setState);
  }, []);
  return state;
}

function BackChevron() {
  return (
    <svg viewBox="0 0 13 22" aria-hidden="true">
      <path d="M10.5 2.2 3 11l7.5 8.8" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AlbumBar() {
  const { title } = useChrome();
  return (
    <Glass variant="regular" className="album-top-glass">
      <button type="button" id="albumBack" className="album-back" aria-label="返回">
        <BackChevron />
      </button>
      <h1 id="albumTitle" data-owned="glisse">{title}</h1>
      <span className="album-top-balance" aria-hidden="true" />
    </Glass>
  );
}

function ArrangeToggle() {
  const { arrange } = useChrome();
  const value = arrange === "time" ? "time" : "tile";
  return (
    <SegmentedControl
      aria-label="排列"
      size="sm"
      items={[
        { value: "tile", label: "平铺" },
        { value: "time", label: "按时间" },
      ]}
      value={value}
      onValueChange={(next) => yll().arrange(next)}
    />
  );
}

function ViewerChrome() {
  const { sheetOpen } = useChrome();
  return (
    <>
      <Glass
        variant="clear"
        interactive
        role="button"
        tabIndex={0}
        id="photoBack"
        className="viewer-back"
      >
        Back
      </Glass>
      <Glass
        variant="clear"
        interactive
        role="button"
        tabIndex={0}
        id="infoBtn"
        className="viewer-bang"
        aria-expanded={sheetOpen ? "true" : "false"}
      >
        !
      </Glass>
    </>
  );
}

function mount(id, node) {
  const host = document.getElementById(id);
  if (!host || host.dataset.glisseMounted === "1") return;
  host.dataset.glisseMounted = "1";
  createRoot(host).render(node);
}

mount("albumTopMount", <AlbumBar />);
mount("albumArrange", <ArrangeToggle />);
mount("viewerChrome", <ViewerChrome />);
