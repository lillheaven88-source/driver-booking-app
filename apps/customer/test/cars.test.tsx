import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { mockApi, renderApp, Reply } from '../../../packages/web-kit/test/utils.tsx';
import { CarsScreen } from '../src/screens/CarsScreen.tsx';

afterEach(() => vi.unstubAllGlobals());
const swift = { id: 'car_1', make: 'Maruti', model: 'Swift', regNo: 'KA01AB1234', transmission: 'manual' };

test('lists cars', async () => {
  mockApi({ 'GET /cars': [swift] });
  renderApp(<CarsScreen />);
  expect(await screen.findByText('Maruti Swift')).toBeInTheDocument();
  expect(screen.getByText(/KA01AB1234 · Manual/)).toBeInTheDocument();
});

test('adds a car', async () => {
  let cars: any[] = [];
  const api = mockApi({
    'GET /cars': () => cars,
    'POST /cars': (b: any) => {
      cars = [{ id: 'car_2', ...b, regNo: 'KA05MN0001' }];
      return cars[0];
    },
  });
  renderApp(<CarsScreen />);
  await userEvent.click(await screen.findByRole('button', { name: /add a car/i }));
  await userEvent.type(screen.getByLabelText(/make/i), 'Hyundai');
  await userEvent.type(screen.getByLabelText(/model/i), 'Creta');
  await userEvent.type(screen.getByLabelText(/registration/i), 'ka05mn0001');
  await userEvent.click(screen.getByRole('radio', { name: /automatic/i }));
  await userEvent.click(screen.getByRole('button', { name: /save car/i }));
  await waitFor(() => expect(api.called('POST /cars')[0]!.body).toEqual({ make: 'Hyundai', model: 'Creta', regNo: 'ka05mn0001', transmission: 'automatic' }));
  expect(await screen.findByText('Hyundai Creta')).toBeInTheDocument();
});

test('delete asks to confirm and shows car_in_use', async () => {
  const api = mockApi({ 'GET /cars': [swift], 'DELETE /cars/car_1': new Reply(409, { code: 'car_in_use' }) });
  renderApp(<CarsScreen />);
  await userEvent.click(await screen.findByRole('button', { name: /remove maruti swift/i }));
  const dialog = screen.getByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: /remove/i }));
  await waitFor(() => expect(api.called('DELETE /cars/car_1')).toHaveLength(1));
  expect(await screen.findByText(/booking in progress/i)).toBeInTheDocument();
});
