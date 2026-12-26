import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { NO_DEVICE_CONNECTIONS, signalBars, type ReadDeviceConnections } from '@/device-link/deviceManagementConnection';
import { useDeviceConnectionReadings } from '@/device-link/useDeviceConnectionReadings';
import { useTheme } from '@/theme';
import { useStableValue } from '@/utils/useStableValue';

const Readings = createContext(NO_DEVICE_CONNECTIONS);

export function HomeDeviceSignals({ focused, ids, read, children }: {
  focused: boolean;
  ids: string[];
  read: ReadDeviceConnections;
  children: ReactNode;
}) {
  const stableIds = useStableValue(ids, (before, after) =>
    before.length === after.length && before.every((id, index) => id === after[index]));
  const readings = useDeviceConnectionReadings(focused, stableIds, read);
  return <Readings.Provider value={readings}>{children}</Readings.Provider>;
}

const barHeights = [4, 7, 10, 13];

export function HomeDeviceSignal({ deviceId }: { deviceId: string }) {
  const { colors } = useTheme();
  const bars = signalBars(useContext(Readings).get(deviceId)?.rttMs ?? null);
  const color = bars >= 3 ? colors.statusDone : bars === 2 ? colors.statusAccent : colors.statusError;
  return (
    <View style={styles.meter} accessible={false} pointerEvents="none">
      {barHeights.map((height, index) => (
        <View key={height} style={[styles.bar, {
          height,
          backgroundColor: !bars ? colors.textTertiary : index < bars ? color : colors.border,
        }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  meter: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, flexShrink: 0 },
  bar: { width: 3, borderRadius: 1 },
});
