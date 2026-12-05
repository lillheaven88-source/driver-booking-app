import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect } from 'react';
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';

export type MarkerKind = 'pickup' | 'driver-free' | 'driver-busy' | 'waiting' | 'me';
export type MapMarker = { id: string; lat: number; lng: number; kind: MarkerKind; title?: string };

const icons = new Map<MarkerKind, L.DivIcon>();
function iconFor(kind: MarkerKind) {
  if (!icons.has(kind)) {
    const size = kind === 'pickup' || kind === 'waiting' ? 28 : 24;
    icons.set(kind, L.divIcon({ className: '', html: `<div class="map-marker ${kind}"></div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }));
  }
  return icons.get(kind)!;
}

function Fit({ markers, enabled }: { markers: MapMarker[]; enabled: boolean }) {
  const map = useMap();
  const key = markers.map((m) => `${m.lat.toFixed(4)},${m.lng.toFixed(4)}`).join('|');
  useEffect(() => {
    if (!enabled || markers.length === 0) return;
    if (markers.length === 1) map.setView([markers[0]!.lat, markers[0]!.lng], Math.max(map.getZoom(), 15));
    else map.fitBounds(L.latLngBounds(markers.map((m) => [m.lat, m.lng])), { padding: [40, 40], maxZoom: 16 });
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function Recenter({ center }: { center: { lat: number; lng: number } }) {
  const map = useMap();
  useEffect(() => {
    map.setView([center.lat, center.lng]);
  }, [center.lat, center.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function MapView(props: {
  center: { lat: number; lng: number };
  zoom?: number;
  markers?: MapMarker[];
  draggablePin?: { lat: number; lng: number; onMove: (p: { lat: number; lng: number }) => void };
  fitToMarkers?: boolean;
  followCenter?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const markers = props.markers ?? [];
  return (
    <MapContainer center={[props.center.lat, props.center.lng]} zoom={props.zoom ?? 14} className={props.className ?? 'map'} style={props.style} scrollWheelZoom>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      {markers.map((m) => (
        <Marker key={m.id} position={[m.lat, m.lng]} icon={iconFor(m.kind)} title={m.title} />
      ))}
      {props.draggablePin && (
        <Marker
          position={[props.draggablePin.lat, props.draggablePin.lng]}
          icon={iconFor('pickup')}
          draggable
          eventHandlers={{
            dragend: (e) => {
              const p = (e.target as L.Marker).getLatLng();
              props.draggablePin!.onMove({ lat: p.lat, lng: p.lng });
            },
          }}
        />
      )}
      <Fit markers={markers} enabled={!!props.fitToMarkers} />
      {props.followCenter && <Recenter center={props.center} />}
    </MapContainer>
  );
}
