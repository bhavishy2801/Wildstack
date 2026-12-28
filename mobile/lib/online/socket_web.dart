import 'package:web_socket_channel/web_socket_channel.dart';

/// Used only to preview the app in a browser, which adds the session cookie by itself.
WebSocketChannel openSocket(Uri uri, Map<String, String> headers) => WebSocketChannel.connect(uri);
const bool nativeCookies = true;
