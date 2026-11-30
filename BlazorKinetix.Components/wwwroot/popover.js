const margin = 8;
const active = [];
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

function viewport() {
    const view = window.visualViewport;
    const left = (view?.offsetLeft ?? 0) + margin;
    const top = (view?.offsetTop ?? 0) + margin;
    return { left, top,
        right: left + (view?.width ?? document.documentElement.clientWidth) - margin * 2,
        bottom: top + (view?.height ?? document.documentElement.clientHeight) - margin * 2 };
}

// Try the original upward arc first, then rotate it towards the free space.
function placeFan(panel, rect, bounds) {
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const items = [...panel.querySelectorAll('.bk-action-position')];
    let best = [];
    let leastOverflow = Infinity;
    for (const rotation of [0, 90, -90, 180, 45, -45, 135, -135]) {
        let overflow = 0;
        const positions = items.map((item, i) => {
            const angle = (205 + rotation + 130 * i / Math.max(1, items.length - 1)) * Math.PI / 180;
            const cx = x + 88 * Math.cos(angle), cy = y + 88 * Math.sin(angle);
            const dx = clamp(cx, bounds.left + item.offsetWidth / 2, bounds.right - item.offsetWidth / 2) - x;
            const dy = clamp(cy, bounds.top + item.offsetHeight / 2, bounds.bottom - item.offsetHeight / 2) - y;
            overflow += Math.abs(cx - x - dx) + Math.abs(cy - y - dy);
            return [dx, dy];
        });
        if (overflow < leastOverflow) { best = positions; leastOverflow = overflow; }
        if (overflow < 0.01) break;
    }
    items.forEach((item, i) => {
        item.style.setProperty('--bk-popover-x', best[i][0] + 'px');
        item.style.setProperty('--bk-popover-y', best[i][1] + 'px');
    });
    panel.style.left = x + 'px';
    panel.style.top = y + 'px';
}

function place(panel, anchor, placement) {
    const a = anchor.getBoundingClientRect();
    const b = viewport();
    if (placement === 'fan') { placeFan(panel, a, b); return; }
    const style = panel.style;
    const field = placement === 'field';
    const menu = placement === 'menu';
    style.maxWidth = field || menu ? (b.right - b.left) + 'px' : 'min(260px, 80vw, ' + (b.right - b.left) + 'px)';
    if (field) style.width = Math.min(a.width, b.right - b.left) + 'px';
    if (menu) style.minWidth = 'min(' + (b.right - b.left) + 'px, max(' + a.width + 'px, 10rem))';
    // Measure the preferred height, including any size limit set by the control.
    style.maxHeight = '';
    const preferredHeight = panel.offsetHeight;
    const w = panel.offsetWidth;
    let x = a.left + (a.width - w) / 2;
    let y;
    let available = b.bottom - b.top;
    if (placement === 'left' || placement === 'right') {
        const left = a.left - b.left - margin, right = b.right - a.right - margin;
        const useLeft = placement === 'left' ? left >= w || left >= right : right < w && left > right;
        x = useLeft ? a.left - margin - w : a.right + margin;
        y = a.top + (a.height - preferredHeight) / 2;
    } else {
        const above = a.top - margin - b.top, below = b.bottom - a.bottom - margin;
        const up = placement === 'top' ? above >= preferredHeight || above >= below
            : below < preferredHeight && above > below;
        available = Math.max(1, up ? above : below);
        y = up ? a.top - margin - Math.min(available, preferredHeight) : a.bottom + margin;
        if (field || menu) x = a.left;
    }
    if (available < preferredHeight) style.maxHeight = available + 'px';
    style.left = clamp(x, b.left, b.right - w) + 'px';
    style.top = clamp(y, b.top, b.bottom - panel.offsetHeight) + 'px';
}

class PopoverAttachment extends HTMLElement {
    disconnectedCallback() { this.detach?.(); }
}
if (!customElements.get('bk-popover-attachment'))
    customElements.define('bk-popover-attachment', PopoverAttachment);

export function attach(marker, selector, placement, component) {
    if (!marker?.isConnected) return;
    if (marker.placement === placement && marker.detach) { marker.refresh(); return; }
    marker.detach?.();
    const panel = marker.parentElement;
    const host = panel.parentElement;
    const anchor = selector ? host.querySelector(selector) : host;
    if (!anchor || !panel.showPopover) return; // Older browsers retain the inline panel.
    const dialog = host.closest('dialog');
    if (dialog && !dialog.open) return;
    const originalStyle = panel.getAttribute('style');
    const fan = placement === 'fan';
    Object.assign(panel.style, { position: 'fixed', inset: 'auto', margin: '0', boxSizing: 'border-box',
        transform: 'none', minWidth: '0', overflow: fan ? 'visible' : 'auto' });
    if (fan) Object.assign(panel.style, { border: '0', padding: '0', background: 'transparent' });
    if (placement !== 'field' && placement !== 'menu') panel.style.border = '0';
    if (placement === 'field' || placement === 'menu') panel.style.color = 'inherit';
    panel.showPopover({ source: anchor });
    const refresh = () => place(panel, anchor, placement);
    refresh();
    panel.querySelector('.bk-listbox-search input')?.focus({ preventScroll: true });

    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let frame = 0;
    const schedule = () => {
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; refresh(); });
    };
    let dismissing = false;
    const dismiss = () => {
        if (dismissing || !marker.isConnected) return;
        dismissing = true;
        component.invokeMethodAsync('Dismiss').catch(error => {
            if (marker.isConnected) console.error('Unable to close the popover.', error);
        });
    };
    function escape(event) {
        if (active.at(-1) !== marker || (event.type === 'keydown' && event.key !== 'Escape')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (panel.contains(document.activeElement)) {
            (anchor.matches('button,input') ? anchor : anchor.querySelector('button,input'))?.focus({ preventScroll: true });
        }
        dismiss();
    }
    active.push(marker);
    window.addEventListener('keydown', escape, { ...options, capture: true });
    dialog?.addEventListener('cancel', escape, options);
    dialog?.addEventListener('close', dismiss, options);
    document.addEventListener('pointerdown', event => {
        if (!host.contains(event.target)) dismiss();
    }, options);
    window.addEventListener('scroll', schedule, { ...options, capture: true });
    window.addEventListener('resize', schedule, options);
    window.visualViewport?.addEventListener('resize', schedule, options);
    window.visualViewport?.addEventListener('scroll', schedule, options);
    const resize = new ResizeObserver(schedule);
    resize.observe(anchor);
    resize.observe(panel);
    const contents = new MutationObserver(schedule);
    contents.observe(panel, { childList: true, subtree: true, characterData: true });
    marker.placement = placement;
    marker.refresh = refresh;
    marker.detach = () => {
        listeners.abort();
        resize.disconnect();
        contents.disconnect();
        cancelAnimationFrame(frame);
        active.splice(active.indexOf(marker), 1);
        if (panel.matches(':popover-open')) panel.hidePopover();
        if (originalStyle === null) panel.removeAttribute('style');
        else panel.setAttribute('style', originalStyle);
        marker.detach = null;
    };
}
