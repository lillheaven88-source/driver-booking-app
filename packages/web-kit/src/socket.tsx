import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './auth.tsx';

export type SocketLike = {
  connected: boolean;
  on(name: string, fn: (...a: any[]) => void): unknown;
  off(name: string, fn?: (...a: any[]) => void): unknown;
  emit(name: string, payload?: unknown): unknown;
  disconnect(): unknown;
};

type Ctx = { socket: SocketLike | null; connected: boolean; everConnected: boolean };
const SocketContext = createContext<Ctx>({ socket: null, connected: false, everConnected: false });

const defaultConnect = (): SocketLike => io({ path: '/api/socket.io', withCredentials: true, transports: ['websocket', 'polling'] });

/**
 * One socket per signed-in session. Events are hints; REST stays the source of truth:
 * after any reconnect every query is refetched.
 */
export function SocketProvider({ children, connect = defaultConnect }: { children: ReactNode; connect?: () => SocketLike }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [state, setState] = useState<Ctx>({ socket: null, connected: false, everConnected: false });
  const connectRef = useRef(connect);

  useEffect(() => {
    if (!user) return;
    const s = connectRef.current();
    let dropped = false;
    let ever = false;
    const onConnect = () => {
      if (dropped) void qc.invalidateQueries();
      dropped = false;
      ever = true;
      setState({ socket: s, connected: true, everConnected: true });
    };
    const onDisconnect = () => {
      dropped = true;
      setState({ socket: s, connected: false, everConnected: ever });
    };
    const onBooking = (b: { id: string }) => {
      qc.setQueryData(['booking', b.id], b);
      void qc.invalidateQueries({ queryKey: ['bookings'] });
      void qc.invalidateQueries({ queryKey: ['driver', 'current'] });
    };
    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('booking:update', onBooking);
    setState({ socket: s, connected: s.connected, everConnected: false });
    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('booking:update', onBooking);
      s.disconnect();
      setState({ socket: null, connected: false, everConnected: false });
    };
  }, [user?.id, qc]); // eslint-disable-line react-hooks/exhaustive-deps

  return <SocketContext.Provider value={state}>{children}</SocketContext.Provider>;
}

export const useSocket = () => useContext(SocketContext);

/** Subscribe to a socket event for the lifetime of the component. */
export function useSocketEvent<T = any>(name: string, handler: (payload: T) => void) {
  const { socket } = useSocket();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!socket) return;
    const fn = (p: T) => ref.current(p);
    socket.on(name, fn);
    return () => {
      socket.off(name, fn);
    };
  }, [socket, name]);
}
