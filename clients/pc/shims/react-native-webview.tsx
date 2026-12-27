// T-Max PC: la caja de los plugins es un iframe con `sandbox="allow-scripts"` (sin red propia, sin acceso a la
// página de T-Max, sin ventanas ni formularios). Imita lo poco que usa la app de react-native-webview:
// `source.html`, `onMessage` y `postMessage()`.
import { Component, createRef } from 'react';

interface Props {
  source: { html: string; baseUrl?: string };
  onMessage?: (e: { nativeEvent: { data: string } }) => void;
  style?: unknown;
  [k: string]: unknown;
}

// Dentro del iframe, la página habla con `window.ReactNativeWebView.postMessage`, igual que en el iPad.
const PRELUDE = '<script>window.ReactNativeWebView={postMessage:function(d){parent.postMessage({tmaxBox:true,data:String(d)},"*");}};</script>';

export class WebView extends Component<Props> {
  private frame = createRef<HTMLIFrameElement>();
  private onWindowMessage = (e: MessageEvent) => {
    const f = this.frame.current;
    if (!f || e.source !== f.contentWindow) return;
    const d = e.data as { tmaxBox?: boolean; data?: unknown } | null;
    if (d && d.tmaxBox && typeof d.data === 'string') this.props.onMessage?.({ nativeEvent: { data: d.data } });
  };

  componentDidMount(): void {
    window.addEventListener('message', this.onWindowMessage);
  }

  componentWillUnmount(): void {
    window.removeEventListener('message', this.onWindowMessage);
  }

  postMessage(data: string): void {
    this.frame.current?.contentWindow?.postMessage(data, '*');
  }

  render() {
    const html = this.props.source.html.replace('<head>', `<head>${PRELUDE}`);
    return (
      <iframe
        ref={this.frame}
        title="plugin"
        sandbox="allow-scripts"
        srcDoc={html}
        style={{ width: 2, height: 2, border: 0, opacity: 0, pointerEvents: 'none' }}
        tabIndex={-1}
        aria-hidden
      />
    );
  }
}

export default WebView;
