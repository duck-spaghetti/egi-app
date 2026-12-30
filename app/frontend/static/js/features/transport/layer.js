import {MODES,MODE_COLORS,modeName,metroColor,lineColor,lineTag,transportGroup,transportGroups} from './badges.js';
import {createStopNames} from './stop-names.js';
/* Scheduled metro/tram/bus layer for the EGI map.
 *
 * TransportLayer.create(map, elements) owns everything about transport on the map:
 * fetching /api/preview/transport for the viewport (debounced, stale requests
 * aborted, no request while the map has no size), drawing stations/stops above
 * lines, the on/off toggle, mode checkboxes and the status line. The rest of the
 * page only creates it, and may call focus() to show only some lines (the
 * "Mostra linee" button of a service) until the user closes the focus chip.
 * Pure helpers are exposed for tests.
 */
const TransportLayer = (() => {
  const BUS_COLOR = MODE_COLORS.bus;
  const UNTIMED_NOTE = "Orari non disponibili come dati aperti (OpenStreetMap).";
  // Distinct, dark enough for white text; used when single lines are focused (F2).
  const LINE_PALETTE = ["#b2182b", "#2166ac", "#1b7837", "#762a83", "#b35806", "#01665e", "#8c510a", "#c51b7d", "#4d4d4d", "#35978f"];
  /** Existing close-scale state shared with transport names and map adapters. */
  const DETAIL_ZOOM = 16;
  const STOP_POINT_ZOOM = 18; // Same settled-view boundary as the server metro projection.
  const ROAD_STOP_POINT_ZOOM = 19;
  const TRAIN_GLYPH = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 1h6a3 3 0 0 1 3 3v6a2.5 2.5 0 0 1-1.6 2.33l1.3 1.94a.75.75 0 1 1-1.25.83L10.95 13h-5.9l-1.5 2.1a.75.75 0 1 1-1.25-.83l1.3-1.94A2.5 2.5 0 0 1 2 10V4a3 3 0 0 1 3-3Zm-1 3v3h8V4a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1Zm1 5.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm6 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"/></svg>';
  const BUS_GLYPH = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 1.5h8a2 2 0 0 1 2 2V12a1 1 0 0 1-1 1v1.25a.75.75 0 0 1-1.5 0V13h-7v1.25a.75.75 0 0 1-1.5 0V13a1 1 0 0 1-1-1V3.5a2 2 0 0 1 2-2Zm0 2v4h8v-4Zm.75 6.25a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm6.5 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"/></svg>';

  /** A popup retains its selected source even if the feed rotates while the request is in flight. */
  function forStop(data, props) {
    if (!props.feed) return data;
    const matches = item => item.feed === props.feed && item.version === props.version;
    const source = data?.sources?.find(matches);
    if (!source || source.availability !== "available") return null;
    return {...data, availability:source.availability, realtime:source.realtime,
            alerts:(data.alerts || []).filter(matches), departures:(data.departures || []).filter(matches)};
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  }

  /** Stable palette colour for a line code, for focused single-line views. */
  function colorForLine(code) {
    let hash = 0;
    for (const char of String(code)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return LINE_PALETTE[hash % LINE_PALETTE.length];
  }

  /** Leaflet path options: thin, semi-transparent network lines that stay under services. */
  function lineStyle(mode, color) {
    if (mode === "metro") return {color: lineColor(mode, color), weight: 3, opacity: 0.42};
    if (mode === "tram") return {color: lineColor(mode, color), weight: 2, opacity: 0.55};
    if (mode === "rail") return {color: lineColor(mode, color), weight: 2.5, opacity: 0.5, dashArray: "8 4"};
    return {color: BUS_COLOR, weight: 1.5, opacity: 0.35};
  }

  /** Focus view: every line strong; bus lines get distinct palette colours. */
  function focusLineStyle(mode, color, code) {
    if (mode === "bus") return {color: colorForLine(code), weight: 4.5, opacity: 0.95};
    return {color: lineColor(mode, color), weight: 6, opacity: 0.95};
  }

  /** Vertex for a line's code label, as [lat, lng]: closest to near ([lat, lng]) or the middle one. */
  function lineLabelPoint(geometry, near = null) {
    const coords = geometry.type === "MultiLineString" ? geometry.coordinates.flat() : geometry.coordinates;
    if (!coords?.length) return null;
    let best = coords[Math.floor(coords.length / 2)];
    if (near) {
      const kx = Math.cos(near[0] * Math.PI / 180);
      let bestDistance = Infinity;
      for (const point of coords) {
        const d = ((point[0] - near[1]) * kx) ** 2 + (point[1] - near[0]) ** 2;
        if (d < bestDistance) [bestDistance, best] = [d, point];
      }
    }
    return [best[1], best[0]];
  }

  function lineChip(row){return transportGroup(row.mode,[row]);}
  function lineChips(rows){return transportGroups(rows||[],{expanded:true});}

  /** Map symbols show only the mode, even at close zoom and during focus. */
  function stopIconHtml(props, highlighted = false, anchored = false) {
    const near = highlighted ? " tl-near" : "";
    const mode=props.transport_type;
    const kind=['metro','rail'].includes(mode)?'tl-station'+(mode==='rail'?' tl-rail':''):'tl-stop tl-'+mode;
    const symbol=`<span class="${kind}${near}">${transportGroup(mode,[],{expanded:false})}</span>${props.group_count>1?`<span class="tl-stop-count" aria-hidden="true">${props.group_count}</span>`:''}`;
    return anchored?`<span class="tl-anchored">${symbol}<span class="tl-stem" aria-hidden="true"></span><span class="tl-ground" aria-hidden="true"></span></span>`:symbol;
  }

  /** Bus/tram ground anchors need one closer zoom than station points. */
  function pointDetail(props,zoom){
    return zoom >= (props.transport_type==='bus'||props.transport_type==='tram'?ROAD_STOP_POINT_ZOOM:STOP_POINT_ZOOM);
  }

  /** Continuous scale grows with map scale; sign faces remain bounded and crossfade from compact symbols. */
  function palinaPresentation(zoom,threshold,maxZoom=20){
    return {progress:maxZoom<=threshold?Number(zoom>=threshold):Math.max(0,Math.min(1,zoom-threshold)),scale:Math.min(.65,.32*2**Math.max(0,zoom-threshold))};
  }

  /** Four style writes on camera zoom; no marker rebuild, layout read or network request. */
  function scalePaline(root,zoom,maxZoom=20){
    for(const [mode,threshold] of [['metro',STOP_POINT_ZOOM],['road',ROAD_STOP_POINT_ZOOM]]){
      const view=palinaPresentation(zoom,threshold,maxZoom);
      root.style.setProperty(`--tl-${mode}-progress`,view.progress);
      root.style.setProperty(`--tl-${mode}-scale`,view.scale);
    }
  }

  function wheelchairText(value) {
    if (value === "yes") return "Accessibile in sedia a rotelle (secondo la fonte)";
    if (value === "no") return "Non accessibile in sedia a rotelle (secondo la fonte)";
    return "Accessibilità in sedia a rotelle: non indicata";
  }

  /** "08:00 (tra 10 min)" for the next hour, "(in partenza)" now, plain time later. */
  function timeText(t) {
    if (t.in_min <= 0) return `${t.time} (in partenza)`;
    return t.in_min < 60 ? `${t.time} (tra ${t.in_min} min)` : t.time;
  }

  /** Predicted time: "22:07 (tra 6 min · +4′)". */
  function realtimeText(t) {
    const delay = t.delay_min ? ` · ${t.delay_min > 0 ? "+" : ""}${t.delay_min}′` : "";
    if (t.in_min <= 0) return `${t.time} (in arrivo${delay})`;
    return t.in_min < 60 ? `${t.time} (tra ${t.in_min} min${delay})` : `${t.time}${delay ? ` (${delay.slice(3)})` : ""}`;
  }

  /** Realtime times when available (marked live), plus the scheduled ones.
   * Realtime only covers trips already tracked, so a nearer scheduled trip may
   * have no prediction yet: scheduled times stay visible as a second line. */
  function directionTimes(d) {
    const scheduledEntries=d.times.length?d.times.map(timeText):['nessun’altra corsa oggi'];
    const scheduled=scheduledEntries.join(' · ');
    if(d.realtime?.length){const entries=d.realtime.map(realtimeText);return {live:true,text:entries.join(' · '),scheduled,entries,scheduledEntries};}
    return {live:false,text:scheduled,scheduled:null,entries:scheduledEntries,scheduledEntries:null};
  }

  /** Alerts ("⚠ header", description on demand); only lines in `relevant` are named.
   * More than two alerts collapse under one "N avvisi" toggle. */
  function alertsHtml(alerts, relevant = null) {
    if (!alerts?.length) return "";
    const items = alerts.map(a => {
      const lines = (a.routes || []).filter(r => !relevant || relevant.has(r));
      return `<li><details><summary><span aria-hidden="true">⚠</span> ${escapeHtml(a.header || "Avviso di servizio")}${lines.length ? ` <small>(${escapeHtml(lines.join(", "))})</small>` : ""}</summary>${a.description ? `<p>${escapeHtml(a.description)}</p>` : ""}</details></li>`;
    }).join("");
    if (alerts.length <= 2) return `<ul class="tl-alerts">${items}</ul>`;
    return `<details class="tl-alerts-group"><summary><span aria-hidden="true">⚠</span> ${alerts.length} avvisi su queste linee</summary><ul class="tl-alerts">${items}</ul></details>`;
  }

  /** Footnote on what the times are. */
  function realtimeNote(data) {
    const status = data?.realtime?.status;
    if (status === "live") return "<span class=\"tl-live-dot\" aria-hidden=\"true\"></span> = previsione in tempo reale (Atac, Roma TPL); gli altri orari, treni inclusi, sono programmati.";
    if (status === "stale") return "Tempo reale non aggiornato: mostro solo orari programmati.";
    return "Orari programmati, non in tempo reale.";
  }

  /** Next departures per line and direction, for a stop popup. */
  function departuresHtml(data) {
    if (!data || data.availability !== "available") return data?.availability==='outside_calendar'?alertsHtml(data.alerts):'<p class="tl-dep-note">Orari non disponibili.</p>';
    if (!data.departures.length) return alertsHtml(data.alerts);
    // Busy stations list many destinations: keep those with trips left, soonest first.
    const pending = data.departures.filter(d => d.times.length || d.realtime?.length);
    if (!pending.length) return alertsHtml(data.alerts);
    const shownDepartures = pending.slice(0, 8);
    const hidden = data.departures.length - shownDepartures.length;
    const rows = shownDepartures.map(d => {
      const shown = directionTimes(d);
      const times = shown.entries;
      const towards = d.headsign ? ` → ${escapeHtml(d.headsign)}` : "";
      const listing=(values,live=false)=>`<ol class="tl-departure-list">${values.map(time=>`<li class="tl-departure-time">${live?'<span class="tl-live-dot" aria-label="tempo reale"></span>':''}<span>${escapeHtml(time)}</span></li>`).join('')}</ol>`;
      return `<li><div class="tl-direction">${lineTag(d)}<span>${towards}</span></div><div class="tl-dep-times${shown.live ? " live" : ""}">${listing(times,shown.live)}</div>${shown.scheduled ? `<div class="tl-dep-scheduled">${listing(shown.scheduledEntries)}</div>` : ""}</li>`;
    }).join("");
    const shownRoutes = new Set(data.departures.map(d => d.route_id));
    const more = hidden > 0 ? `<p class="tl-dep-note">${hidden === 1 ? "1 altra destinazione" : `${hidden} altre destinazioni`} senza corse a breve non ${hidden === 1 ? "mostrata" : "mostrate"}.</p>` : "";
    return `${alertsHtml(data.alerts, shownRoutes)}<ul class="tl-departures">${rows}</ul>${more}<p class="tl-dep-note">${realtimeNote(data)} Aggiornato alle ${escapeHtml(data.now)}.</p>`;
  }

  function popupHtml(props, departures = null) {
    const kind = props.kind === "entrance" ? '<span class="tl-popup-kind">Ingresso metro (OpenStreetMap)</span>' : '';
    const code = props.code ? `<span class="tl-stop-code">${escapeHtml(props.code)}</span>` : '';
    const times = props.untimed ? "" : departures ?? "Carico i prossimi passaggi…";
    const source = props.untimed ? "Rete da © OpenStreetMap contributors (ODbL 1.0) · servizio odierno non verificato" : `Linee in servizio oggi · ${props.transport_type === "rail" ? "Trenitalia (NeTEx, NAP nazionale)" : "Roma Servizi per la Mobilità"}`;
    return `<strong>${escapeHtml(props.name)}</strong><br>${kind}<div class="tl-popup-lines">${lineChips(props.routes)}</div>${code}<div class="tl-dep">${times}</div><small>${escapeHtml(wheelchairText(props.wheelchair_boarding))}<br>${source}</small>`;
  }

  /** Attribute route geometry without presenting OSM as a scheduled service. */
  function routePopupHtml(props) {
    const source = props.untimed ? `© OpenStreetMap contributors (ODbL 1.0) · ${UNTIMED_NOTE}` : `Percorso programmato · ${props.transport_type === "rail" ? "Trenitalia (NeTEx, NAP nazionale)" : "Roma Servizi per la Mobilità"}`;
    return `<strong>${escapeHtml({metro: "Metro", rail: "Treno", tram: "Tram"}[props.transport_type] || "Autobus")} ${escapeHtml(props.code || props.name)}</strong><br><small>${source}</small>`;
  }

  /** Status line for the transport panel. */
  function statusText(data) {
    if (data.availability === "unavailable") return "Dati trasporti non disponibili. Nuovo controllo automatico; i servizi EGI restano consultabili.";
    if (data.availability === "outside_calendar") return "Il feed disponibile non contiene servizio programmato per oggi. In attesa di aggiornamento.";
    const osm = data.osm_rail?.availability === "available" ? " Ferrovie aggiuntive: © OpenStreetMap contributors (ODbL 1.0), senza orari; servizio odierno non verificato." : "";
    if (osm && !(data.sources || []).some(s => !s.untimed && s.availability === "available")) return osm.trim();
    const format = value => value ? new Date(value).toLocaleString("it-IT", {timeZone:(typeof window!=="undefined" && window.EGI_MAP_CONTEXT?.profile?.timezone) || "Europe/Rome"}) : "non disponibile";
    const refresh = data.refresh || {};
    let warning = refresh.result === "failed" ? " Ultimo tentativo fallito: uso l’ultima versione valida." : "";
    if (data.refresh_stale) warning += " Nessun controllo automatico nelle ultime 24 ore: verificare il job di aggiornamento.";
    return `Rete programmata per ${data.service_date}. Ultimo controllo riuscito: ${format(refresh.last_checked_at)}. Dati aggiornati: ${format(data.manifest?.updated_at)}.${warning}${osm}`;
  }

  /** Query for the viewport, or null while the map has no usable size or bounds. */
  function viewportQuery(size, bounds, zoom, modes) {
    let west=bounds.getWest(),south=bounds.getSouth(),east=bounds.getEast(),north=bounds.getNorth();
    const extent=typeof window!=="undefined" && window.EGI_MAP_CONTEXT?.profile?.search_extent;
    if(extent){west=Math.max(west,extent[0]);south=Math.max(south,extent[1]);east=Math.min(east,extent[2]);north=Math.min(north,extent[3]);}
    if (!(size.x > 0 && size.y > 0 && west < east && south < north)) return null;
    return new URLSearchParams({west, south, east, north, zoom, modes: [...modes].join(",")});
  }

  function create(map, elements) {
    let disposed=false;
    const listeners=new AbortController(),cleanup=[];
    const ownMap=(event,callback)=>{map.on(event,callback);cleanup.push(()=>map.off?.(event,callback));};
    const ownOnce=(event,callback)=>{map.once(event,callback);cleanup.push(()=>map.off?.(event,callback));};
    // Services (markerPane, z 600) stay above the network: lines z 350, stops z 450.
    if (!map.getPane("transportLines")) map.createPane("transportLines").style.zIndex = 350;
    if (!map.getPane("transportStops")) map.createPane("transportStops").style.zIndex = 450;
    const layer = L.layerGroup().addTo(map);
    const names=createStopNames(map.getContainer());
    const refreshNames=()=>names.refresh(map.getZoom());
    const syncDetail = () => {
      map.getContainer().classList.toggle("tl-detail", map.getZoom() >= DETAIL_ZOOM || Boolean(focused));
      map.getContainer().classList.toggle("tl-focused", Boolean(focused));
    };
    ownMap("zoomend", ()=>{syncDetail();refreshNames();});
    ownMap("moveend",refreshNames);
    ownMap("resize",refreshNames);
    const modes = new Set(elements.modes ? MODES.filter(mode=>elements.modes[mode]?.checked) : MODES);
    let visible = false;
    let features = [];
    let request = null;
    let timer = null;
    let focused = null; // {routeIds, label, stopIds:Set}
    // While a transport popup is open, new data waits: re-rendering would close it
    // (opening a popup pans the map, which triggers a reload).
    let popupOpen = false,info=null;
    let held = null;
    const chip = document.createElement("div");
    chip.className = "tl-focus-chip";
    chip.hidden = true;
    if(elements.preview)elements.preview.mount('transport',map,chip);else map.getContainer().appendChild(chip);
    L.DomEvent.disableClickPropagation(chip);

    function setStatus(text) {
      if (elements.status) elements.status.textContent = text;
    }

    function render() {
      popupOpen = false;
      held = null;
      info?.remove();info=null;names.clear();layer.clearLayers();
      syncDetail();
      if (disposed || !visible) return;
      const stops=[];
      for (const feature of features) {
        const props = feature.properties;
        const geometry = feature.geometry;
        if (geometry.type === "Point") {
          const [lng, lat] = geometry.coordinates;
          const station = props.kind === "station" || props.transport_type === "metro" || props.transport_type === "rail";
          const ids = props.stop_ids || [props.stop_id];
          const near = Boolean(focused && ids.some(id => focused.stopIds.has(id)));
          const marker=L.marker([lat, lng], {
            icon: L.divIcon({className: "tl-icon", html: stopIconHtml(props, near), iconSize: null}),
            keyboard: true,
            title: props.name,
            zIndexOffset: near ? 1000 : station ? 500 : 0,
            pane: "transportStops",
          });
          if(elements.openInfo){
            marker.on('click',()=>{
              info?.remove();info=elements.openInfo(popupHtml(props));popupOpen=true;
              const selected=info;selected.on('close',()=>{if(info===selected){info=null;releasePopup();}});
              if(!props.untimed)void loadDepartures(selected,ids,props);
            });
          }else marker.bindPopup(popupHtml(props), {maxWidth:280})
            .on('popupopen',event=>{popupOpen=true;refreshNames();if(!props.untimed)loadDepartures(event.popup,ids,props);})
            .on('popupclose',releasePopup);
          marker.addTo(layer);
          stops.push({element:marker.getElement?.(),props,near});
        } else {
          const style = focused ? focusLineStyle(props.transport_type, props.color, props.code) : lineStyle(props.transport_type, props.color);
          const route=L.geoJSON(geometry,{style,interactive:true,pane:'transportLines'});
          if(elements.openInfo)route.on('click',()=>{
            info?.remove();info=elements.openInfo(routePopupHtml(props));popupOpen=true;
            const selected=info;selected.on('close',()=>{if(info===selected){info=null;releasePopup();}});
          });
          else route.bindPopup(routePopupHtml(props)).on('popupopen',()=>{popupOpen=true;refreshNames();}).on('popupclose',releasePopup);
          route.addTo(layer);
        }
      }
      names.update(stops,map.getZoom());
    }

    async function load() {
      request?.abort();
      if (disposed || !visible) return;
      if (!modes.size && !focused) {
        features = [];
        render();
        return setStatus("Seleziona almeno una modalità di trasporto.");
      }
      const query = viewportQuery(map.getSize(), map.getBounds(), map.getZoom(), modes.size ? modes : new Set(MODES));
      if (!query) {
        // The map container has no size yet (first paint, hidden view): retry on resize.
        ownOnce("resize", schedule);
        return;
      }
      if (focused) query.set("routes", focused.routeIds.join(","));
      const current = new AbortController();
      request = current;
      try {
        const response = await fetch("/api/preview/transport", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...Object.fromEntries(query),west:Number(query.get("west")),south:Number(query.get("south")),east:Number(query.get("east")),north:Number(query.get("north")),zoom:Number(query.get("zoom"))}),signal:current.signal});
        if (!response.ok) throw Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (disposed || current.signal.aborted) return;
        setStatus(statusText(data));
        if (popupOpen) {
          held = data.features;
          return;
        }
        features = data.features;
        render();
      } catch (error) {
        if (error.name === "AbortError" || current.signal.aborted) return;
        setStatus("Trasporti non raggiungibili. I dati già caricati restano visibili; nuovo tentativo automatico tra un minuto.");
      }
    }

    function releasePopup() {
      if(disposed)return;
      popupOpen = false;
      if (held) {
        features = held;
        held = null;
        render();
      }else refreshNames();
    }

    /** Fill an open stop popup with the next departures of its (focused) lines. */
    async function loadDepartures(popup, stopIds, props) {
      const params = new URLSearchParams({stops: stopIds.join(","), limit: "3"});
      const routeIds = (props.routes || []).map(r => r.route_id).filter(id => !focused || focused.routeIds.includes(id));
      if (routeIds.length) params.set("routes", routeIds.join(","));
      let data = null;
      try {
        const response = await fetch(`/api/preview/transit/departures?${params}`,{signal:listeners.signal});
        if (response.ok) data = await response.json();
      } catch (_error) { /* shown as unavailable */ }
      if (disposed || listeners.signal.aborted || !popup.isOpen()) return;
      // setContent, not DOM edits: Leaflet's popup.update() re-renders the bound HTML.
      popup.setContent(popupHtml(props, departuresHtml(forStop(data, props))));refreshNames();
    }

    function schedule() {
      if(disposed) return;
      clearTimeout(timer);
      timer = setTimeout(load, 180);
    }

    function setVisible(value) {
      if(disposed) return;
      visible = value;
      if (!visible && focused) clearFocus(false);
      if (elements.toggle) {
        elements.toggle.hidden = false;
        elements.toggle.classList.toggle("active", visible);
        elements.toggle.setAttribute("aria-pressed", String(visible));
      }
      render();
      schedule();
    }

    /** Show only routeIds; highlight stopIds; fit the map to points ([lat, lng]); onClear runs when the focus ends. */
    function focus({routeIds, label, stopIds = [], points = [], onClear = null}) {
    elements.preview?.begin('transport',map,()=>clearFocus());
      focused = {routeIds: [...new Set(routeIds)].slice(0, 80), label, stopIds: new Set(stopIds), center: points[0] || null, onClear};
      chip.innerHTML = `<span>${escapeHtml(label)}</span><button type="button" aria-label="Chiudi vista linee e mostra tutta la rete">✕</button>`;
      chip.querySelector("button").addEventListener("click", () => clearFocus(), {signal:listeners.signal});
      chip.hidden = false;
      features = [];
      if (points.length) map.fitBounds(L.latLngBounds(points).pad(0.25), {maxZoom: 16});
      setVisible(true); // schedules the focused request
    }

    function clearFocus(reload = true) {
      request?.abort();clearTimeout(timer);
      const onClear = focused?.onClear;
      focused = null;
    elements.preview?.finish('transport');
      onClear?.();
      chip.hidden = true;
      features = [];
      render();
      if (reload) schedule();
    }

    elements.toggle?.addEventListener("click", () => {
      const next=!visible;
      modes.clear();
      for (const mode of MODES) {
        if(next) modes.add(mode);
        if(elements.modes?.[mode]) elements.modes[mode].checked=next;
      }
      setVisible(next);
    }, {signal:listeners.signal});
    for (const mode of MODES) {
      elements.modes?.[mode]?.addEventListener("change", event => {
        if (event.target.checked) modes.add(mode); else modes.delete(mode);
        features = [];
        render();
        if (focused) clearFocus(false);
        setVisible(modes.size > 0);
      }, {signal:listeners.signal});
    }
    ownMap("moveend", schedule);
    const interval=setInterval(load,60000);
    setVisible(false);
    return {setVisible, isVisible: () => visible, reload: load, focus, clearFocus, focusedRoutes: () => focused?.routeIds || null, dispose(){clearFocus(false);disposed=true;visible=false;info?.remove();info=null;listeners.abort();request?.abort();clearTimeout(timer);clearInterval(interval);for(const clean of cleanup)clean();names.dispose();layer.off?.();layer.remove?.();chip.remove?.();}};
  }

  return {forStop,modeName,lineChip,transportGroup,transportGroups,lineTag,metroColor,palinaPresentation,scalePaline,pointDetail,STOP_POINT_ZOOM,ROAD_STOP_POINT_ZOOM,DETAIL_ZOOM, TRAIN_GLYPH, UNTIMED_NOTE, routePopupHtml, directionTimes, realtimeText, alertsHtml, realtimeNote, create, statusText, viewportQuery, lineStyle, focusLineStyle, lineLabelPoint, colorForLine, stopIconHtml, popupHtml, lineColor, departuresHtml, timeText, wheelchairText};
})();

export {TransportLayer};
