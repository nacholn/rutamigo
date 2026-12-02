/*
 * Rutamigo service worker — Web Push only (Block 7b, docs/features/FEATURE_PUSH.md).
 *
 * No fetch handler and no cache: it never serves pages, so it cannot make the app stale.
 * - push: shows the notification the backend rendered in the recipient's language
 *   ({ notificationId, type, title, body, url, badgeCount }). `tag` = notificationId, so a
 *   collapsed notification (same id) replaces the one already on screen.
 * - notificationclick: focuses an open Rutamigo tab and navigates it, else opens a new one.
 * - pushsubscriptionchange: re-subscribes with the same key and tells the open pages to send
 *   the new subscription to the backend (the worker has no session token). With no page open,
 *   the app re-sends it on its next load (usePushSubscription).
 *
 * Only `self` is used (no bare `clients` / `registration`), so the unit test can run this file
 * against a fake ServiceWorkerGlobalScope.
 */
'use strict';

var ICON = '/icons/icon-192x192.png';
var BADGE = '/icons/icon-192x192.png';
var FALLBACK_TITLE = 'Rutamigo';
var FALLBACK_URL = '/';
var RESUBSCRIBE_MESSAGE = 'ra:push-resubscribe';

/** Same-origin absolute URL for a payload path; anything off-site falls back to the home page. */
function safeUrl(path) {
  try {
    var url = new URL(typeof path === 'string' && path ? path : FALLBACK_URL, self.location.origin);
    return url.origin === self.location.origin ? url.href : new URL(FALLBACK_URL, self.location.origin).href;
  } catch (e) {
    return new URL(FALLBACK_URL, self.location.origin).href;
  }
}

function readPayload(event) {
  if (!event.data) return {};
  try {
    var value = event.data.json();
    return value && typeof value === 'object' ? value : {};
  } catch (e) {
    try {
      return { body: event.data.text() };
    } catch (e2) {
      return {};
    }
  }
}

function showPush(event) {
  var payload = readPayload(event);
  var options = {
    body: typeof payload.body === 'string' ? payload.body : '',
    icon: ICON,
    badge: BADGE,
    data: { url: safeUrl(payload.url), notificationId: payload.notificationId || null, type: payload.type || null },
  };
  if (typeof payload.notificationId === 'string' && payload.notificationId) options.tag = payload.notificationId;
  var title = typeof payload.title === 'string' && payload.title ? payload.title : FALLBACK_TITLE;
  var tasks = [self.registration.showNotification(title, options)];
  var nav = self.navigator;
  if (nav && typeof payload.badgeCount === 'number' && typeof nav.setAppBadge === 'function') {
    tasks.push(
      (payload.badgeCount > 0 ? nav.setAppBadge(payload.badgeCount) : nav.clearAppBadge()).catch(function () {})
    );
  }
  return Promise.all(tasks);
}

function openUrl(url) {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var client = list[i];
      if (new URL(client.url).origin !== self.location.origin) continue;
      return client.focus().then(function (focused) {
        var target = focused || client;
        if (typeof target.navigate === 'function') {
          return target.navigate(url).catch(function () {
            return self.clients.openWindow(url);
          });
        }
        return self.clients.openWindow(url);
      });
    }
    return self.clients.openWindow(url);
  });
}

function resubscribe(event) {
  var old = event.oldSubscription;
  var key = old && old.options ? old.options.applicationServerKey : null;
  var subscribing = key
    ? self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(function () {
        return null;
      })
    : Promise.resolve(null);
  return subscribing.then(function () {
    return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) list[i].postMessage({ type: RESUBSCRIBE_MESSAGE });
    });
  });
}

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function (event) {
  event.waitUntil(showPush(event));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var data = event.notification.data || {};
  event.waitUntil(openUrl(safeUrl(data.url)));
});

self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil(resubscribe(event));
});
