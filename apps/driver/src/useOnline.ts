import { api, useSocket } from '@dilber/web-kit';
import { useEffect, useRef, useState } from 'react';
import { createOnlineController, fixedGeolocation, type OnlineController, type OnlineState } from './online.ts';

export const TEST_LOCATION = { lat: 12.9756, lng: 77.6066 };

let controller: OnlineController | null = null;
let controllerTest = false;
let emitRef: ((lat: number, lng: number) => void) | null = null;

function getController(testLocation: boolean): OnlineController {
  if (!controller || controllerTest !== testLocation) {
    controllerTest = testLocation;
    controller = createOnlineController({
      geolocation: testLocation ? fixedGeolocation(TEST_LOCATION.lat, TEST_LOCATION.lng) : navigator.geolocation,
      wakeLock: async () => ((navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null),
      emit: (lat, lng) => emitRef?.(lat, lng),
      post: (path, body) => api(path, { method: 'POST', body }),
      now: Date.now,
      doc: document,
    });
  }
  return controller;
}

/** One online controller per page; location pings go out over the current socket. */
export function useOnline(testLocation: boolean) {
  const { socket } = useSocket();
  const c = getController(testLocation);
  const [state, setState] = useState<OnlineState>(c.state);
  const socketRef = useRef(socket);
  socketRef.current = socket;
  useEffect(() => {
    emitRef = (lat, lng) => socketRef.current?.emit('driver:location', { lat, lng });
  }, []);
  useEffect(() => {
    setState(c.state);
    const off = c.subscribe(setState);
    return () => {
      off();
    };
  }, [c]);
  return { controller: c, state };
}
