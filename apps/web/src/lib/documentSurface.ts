// A document-wide :has() can invalidate every thread for each portal mutation.
// React 19 ref cleanups keep the marker through exit and overlapping surfaces.
export function surfaceMarker(attribute: `data-${string}`) {
  const counts = new WeakMap<Element, number>();
  return (element: Element | null | undefined) => {
    if (!element) return;
    const count = counts.get(element) ?? 0;
    if (!count) element.setAttribute(attribute, "");
    counts.set(element, count + 1);
    return () => {
      const remaining = (counts.get(element) ?? 1) - 1;
      counts.set(element, remaining);
      if (!remaining) element.removeAttribute(attribute);
    };
  };
}

export function documentSurface(attribute: `data-${string}`) {
  const mark = surfaceMarker(attribute);
  return (node: HTMLElement | null) => mark(node?.ownerDocument.documentElement);
}

export const containsChat = surfaceMarker("data-contains-chat");
export const drawerPresent = surfaceMarker("data-drawer-present");
export const panelChanging = surfaceMarker("data-panel-changing");
export const detailsPresent = surfaceMarker("data-details-present");
export const detailsVisible = surfaceMarker("data-details-visible");
export const usageSurface = documentSurface("data-usage-visible");
export const chiefSurface = documentSurface("data-chief-visible");
export const fullscreenSurface = documentSurface("data-native-fullscreen");
