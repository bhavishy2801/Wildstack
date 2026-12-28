import 'package:web_socket_channel/io.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

/// Phones send the session themselves; there is no browser to do it.
WebSocketChannel openSocket(Uri uri, Map<String, String> headers) =>
    IOWebSocketChannel.connect(uri, headers: headers, pingInterval: const Duration(seconds: 15), connectTimeout: const Duration(seconds: 70));
const bool nativeCookies = false;
