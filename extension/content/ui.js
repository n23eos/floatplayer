"use strict";
var YTFP = globalThis.YTFP || (globalThis.YTFP = {});
YTFP.ui = {
  paintSlider(slider) {
    const percent = YTFP.utils.sliderFillPercent(slider.value, slider.min, slider.max);
    slider.style.setProperty("--ytfp-fill", `${percent}%`);
  },
  icon(doc, shape, size = 14) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size)); svg.setAttribute("height", String(size));
    svg.setAttribute("fill", "currentColor"); svg.setAttribute("aria-hidden", "true");
    const path = doc.createElementNS(ns, "path");
    path.setAttribute("d", typeof shape === "string" ? shape : shape.d);
    if (shape.fillRule) path.setAttribute("fill-rule", shape.fillRule);
    svg.append(path); return svg;
  },
  /**
   * Следит за заменой <video> внутри перенесённого плеера и на SPA-навигации.
   * bind(video) вызывается при появлении нового элемента и может вернуть cleanup().
   */
  observeVideo(getVideo, bind, { playerRoot } = {}) {
    let boundVideo = null;
    let unbind = null;
    let disposed = false;

    function sync() {
      if (disposed) return;
      const next = getVideo ? getVideo() : null;
      if (next === boundVideo) return;
      if (unbind) {
        try { unbind(); } catch (_) {}
        unbind = null;
      }
      boundVideo = next;
      if (boundVideo && typeof bind === "function") {
        const result = bind(boundVideo);
        if (typeof result === "function") unbind = result;
      }
    }

    const root = playerRoot ||
      (getVideo && getVideo()?.closest?.("#movie_player, #shorts-player")) ||
      YTFP.pip?.getMovedPlayer?.() ||
      YTFP.playerApi?.getPlayerRoot?.();
    const Observer = root?.ownerDocument?.defaultView?.MutationObserver || globalThis.MutationObserver;
    const observer = root && Observer ? new Observer(sync) : null;
    if (observer) observer.observe(root, { childList: true, subtree: true });
    document.addEventListener("yt-navigate-finish", sync);
    sync();

    return {
      sync,
      cleanup() {
        disposed = true;
        observer?.disconnect();
        document.removeEventListener("yt-navigate-finish", sync);
        if (unbind) {
          try { unbind(); } catch (_) {}
          unbind = null;
        }
        boundVideo = null;
      }
    };
  }
};
