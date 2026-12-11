(function () {
  // Event tracking: counts clicks that matter (Etsy buttons, guide downloads, newsletter
  // signups, language changes, links to other sites, video plays). Sent to /api/event
  // (functions/api/event.js), stored in Cloudflare D1. No cookies, nothing personal.
  // Page views themselves are counted by Cloudflare Web Analytics, added by Cloudflare.
  var pageLang = document.documentElement.lang || "en";

  function track(name, label) {
    try {
      var body = JSON.stringify({
        event: name,
        label: label || "",
        page: location.pathname,
        lang: pageLang,
        ref: document.referrer
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon("/api/event", new Blob([body], { type: "text/plain" }));
      } else {
        fetch("/api/event", { method: "POST", body: body, keepalive: true });
      }
    } catch (e) {}
  }

  document.addEventListener("click", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (!link) return;
    var url;
    try { url = new URL(link.href, location.href); } catch (e) { return; }
    var host = url.hostname.replace(/^www\./, "");

    if (url.protocol === "mailto:") return track("email_click", url.pathname);
    if (/(^|\.)etsy\.com$/.test(host)) {
      var row = link.closest(".buy-row");
      var name = row && row.querySelector(".buy-option-name");
      return track("etsy_click", (name ? name.textContent.trim() + " | " : "") + url.pathname);
    }
    if (url.origin === location.origin) {
      if (/\/assets\/guide\/.+\.pdf$/i.test(url.pathname)) return track("guide_download", url.pathname);
      if (/\.(pdf|zip|png|jpe?g)$/i.test(url.pathname) && link.hasAttribute("download")) return track("file_download", url.pathname);
      if (link.closest(".language-menu")) return track("language_switch", pageLang + " > " + (link.getAttribute("hreflang") || ""));
      return;
    }
    if (/^https?:$/.test(url.protocol)) track("outbound_click", host + url.pathname);
  });

  document.querySelectorAll(".product-gallery").forEach(function (gallery) {
    var main = gallery.querySelector(".gallery-main");
    gallery.querySelectorAll(".gallery-thumbs a").forEach(function (thumb) {
      thumb.addEventListener("click", function (event) {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        main.src = thumb.href;
        main.alt = thumb.querySelector("img").alt;
        gallery.querySelectorAll(".gallery-thumbs a").forEach(function (other) {
          other.removeAttribute("aria-current");
        });
        thumb.setAttribute("aria-current", "true");
      });
    });
  });

  // Messages in the page's language (html lang). Add a block for each new language.
  var TEXT = {
    en: {
      thanks: "Thank you, you're signed up. If you don't see the email, check your spam folder and mark it as not spam.",
      notConnected: "Signup isn't connected yet.",
      sending: "Sending...",
      error: "Something went wrong. Please try again."
    },
    cs: {
      thanks: "Děkuji, jste přihlášeni. Pokud e-mail nevidíte, podívejte se do složky se spamem a označte ho jako „není spam“.",
      notConnected: "Přihlašování zatím není propojené.",
      sending: "Odesílám…",
      error: "Něco se pokazilo. Zkuste to prosím znovu."
    }
  };
  var text = TEXT[document.documentElement.lang] || TEXT.en;

  document.querySelectorAll("[data-newsletter]").forEach(function (form) {
    var status = form.querySelector(".newsletter-status");
    var button = form.querySelector("button");

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var endpoint = form.getAttribute("action");

      if (form.elements.website.value) {
        status.textContent = text.thanks;
        form.reset();
        return;
      }
      if (!endpoint) {
        status.textContent = text.notConnected;
        return;
      }

      button.disabled = true;
      status.textContent = text.sending;
      fetch(endpoint, { method: "POST", body: new URLSearchParams(new FormData(form)) })
        .then(function (response) { return response.json(); })
        .then(function (result) {
          if (!result.ok) throw new Error("rejected");
          track("newsletter_signup", location.pathname);
          status.textContent = text.thanks;
          form.reset();
        })
        .catch(function () {
          status.textContent = text.error;
        })
        .finally(function () { button.disabled = false; });
    });
  });

  var unsubscribe = document.querySelector("[data-unsubscribe]");
  if (unsubscribe) {
    var code = new URLSearchParams(location.search).get("u");
    var unsubscribeButton = unsubscribe.querySelector("button");
    var unsubscribeStatus = unsubscribe.querySelector("[role=status]");
    if (!code) {
      unsubscribeButton.hidden = true;
      unsubscribeStatus.textContent = "This link isn't valid.";
    }
    unsubscribeButton.addEventListener("click", function () {
      unsubscribeButton.disabled = true;
      fetch(unsubscribe.dataset.unsubscribe, {
        method: "POST",
        body: new URLSearchParams({ action: "unsubscribe", u: code })
      })
        .then(function (response) { return response.json(); })
        .then(function (result) {
          if (!result.ok) throw new Error("rejected");
          unsubscribeButton.hidden = true;
          unsubscribeStatus.textContent = "You are unsubscribed, and your details have been deleted.";
        })
        .catch(function () {
          unsubscribeButton.disabled = false;
          unsubscribeStatus.textContent = "Something went wrong. Please try again.";
        });
    });
  }

  document.querySelectorAll(".video").forEach(function (video) {
    video.querySelector(".video-play").addEventListener("click", function () {
      track("video_play", video.dataset.youtubeId || video.dataset.youtubePlaylist || "");
      var frame = document.createElement("iframe");
      frame.src = video.dataset.youtubePlaylist
        ? "https://www.youtube-nocookie.com/embed/videoseries?list=" + encodeURIComponent(video.dataset.youtubePlaylist) + "&autoplay=1"
        : "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(video.dataset.youtubeId) + "?autoplay=1";
      frame.title = video.dataset.title;
      frame.allow = "autoplay; encrypted-media; picture-in-picture";
      frame.allowFullscreen = true;
      video.replaceChildren(frame);
      video.classList.add("video-playing");
    });
  });

  // Wiki search: filters every article of this language as you type.
  // Ignores case and accents (so "bozic" finds "Božič"); the form sends ?q= to the wiki home from article pages.
  var results = document.querySelector("[data-wiki-results]");
  if (results) {
    var index = document.querySelector("[data-wiki-index]");
    var empty = results.querySelector("[data-wiki-empty]");
    var items = results.querySelectorAll(".wiki-item");
    var fold = function (text) {
      return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    };
    items.forEach(function (item) { item.dataset.search = fold(item.dataset.search); });
    var search = function (query) {
      var words = fold(query).trim().split(/\s+/).filter(Boolean);
      if (!words.length) {
        results.hidden = true;
        index.hidden = false;
        return;
      }
      var shown = 0;
      items.forEach(function (item) {
        var match = words.every(function (word) { return item.dataset.search.indexOf(word) !== -1; });
        item.hidden = !match;
        if (match) shown++;
      });
      empty.hidden = shown > 0;
      results.hidden = false;
      index.hidden = true;
    };
    document.querySelectorAll("[data-wiki-search]").forEach(function (form) {
      var input = form.querySelector("input");
      var start = new URLSearchParams(location.search).get("q");
      if (start) { input.value = start; search(start); }
      input.addEventListener("input", function () { search(input.value); });
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        search(input.value);
        var first = results.querySelector(".wiki-item:not([hidden]) a");
        if (first) first.focus();
      });
    });
  }

  // Shop: pressing a format row shows its picture (cover, or the poster) large in the gallery.
  document.querySelectorAll(".shop-hero").forEach(function (shop) {
    var main = shop.querySelector(".gallery-main");
    if (!main) return;
    shop.querySelectorAll(".buy-row-text").forEach(function (row) {
      row.addEventListener("click", function () {
        main.src = row.dataset.preview;
        main.alt = row.dataset.previewAlt;
        shop.querySelectorAll(".buy-row").forEach(function (other) { other.classList.remove("is-selected"); });
        row.closest(".buy-row").classList.add("is-selected");
        shop.querySelectorAll(".gallery-thumbs a").forEach(function (thumb) {
          if (thumb.getAttribute("href") === row.dataset.preview) thumb.setAttribute("aria-current", "true");
          else thumb.removeAttribute("aria-current");
        });
        var top = main.getBoundingClientRect().top;
        if (top < 0 || top > window.innerHeight * 0.6) main.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  });

  // Phone menu: the three-line button opens and closes the main menu.
  var menuButton = document.querySelector(".menu-toggle");
  if (menuButton) {
    var header = menuButton.closest(".site-header");
    var setMenu = function (open) {
      header.classList.toggle("menu-open", open);
      menuButton.setAttribute("aria-expanded", open ? "true" : "false");
    };
    menuButton.addEventListener("click", function () { setMenu(!header.classList.contains("menu-open")); });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && header.classList.contains("menu-open")) { setMenu(false); menuButton.focus(); }
    });
  }

  // Language menu: close it when clicking elsewhere or pressing Escape.
  document.querySelectorAll(".language-menu").forEach(function (menu) {
    document.addEventListener("click", function (event) {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
    menu.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && menu.open) {
        menu.open = false;
        menu.querySelector("summary").focus();
      }
    });
  });
})();
