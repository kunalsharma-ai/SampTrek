import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Card, GradientButton, IconTile, LoadState, Muted, Screen } from '@/components/ui';
import { useApi } from '@/lib/session';
import { useLoad } from '@/lib/use-load';
import { useTheme } from '@/lib/theme';

export interface ChatStatus { state: 'OFF' | 'PENDING' | 'READY' | 'FAILED'; account: string; message: string | null }

/**
 * SampConnect chat (docs/SAMPCONNECT_CHAT.md, master prompt v2.0 section 10). The phone app does not embed
 * SampConnect: Chat opens it signed in, with a one-use code, in the browser or SampConnect's own app.
 */
export default function Chat() {
  const { c } = useTheme();
  const api = useApi();
  const status = useLoad<ChatStatus>('/sampconnect/chat/status');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ url: string }>('/sampconnect/chat/launch', { view: 'tab' });
      await Linking.openURL(r.url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const s = status.data;
  return (
    <Screen title="Chat" subtitle="SampConnect" onRefresh={status.reload} refreshing={status.refreshing}>
      <LoadState loading={status.loading} error={status.error} onRetry={status.reload} />
      {s && (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <IconTile icon="message-circle" size={44} colors={[c.primary, c.magenta]} />
            <View style={{ flex: 1 }}>
              <Muted>Messages, calls and meetings with your team, already signed in.</Muted>
            </View>
          </View>
          {s.state === 'OFF' ? (
            <Muted>{s.message ?? 'SampConnect is not on for you.'}</Muted>
          ) : (
            <>
              {!!s.message && <Muted style={{ marginBottom: 10 }}>{s.message}</Muted>}
              <GradientButton title="Open SampConnect" icon="external-link" onPress={() => void open()} busy={busy} />
              {!!error && <Muted style={{ marginTop: 10, color: c.bad }}>{error}</Muted>}
              <Muted style={{ marginTop: 10 }}>It opens in your browser, or in the SampConnect app if you have it. For the SampConnect app on its own, choose a password there with Forgot password.</Muted>
            </>
          )}
        </Card>
      )}
    </Screen>
  );
}
