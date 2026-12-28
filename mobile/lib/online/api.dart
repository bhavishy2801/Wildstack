import 'dart:async';
import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:web_socket_channel/web_socket_channel.dart';

import 'socket_io.dart' if (dart.library.js_interop) 'socket_web.dart';

/// The server the app plays on. For local tests: --dart-define=SERVER=http://10.0.2.2:5180
const serverUrl = String.fromEnvironment('SERVER', defaultValue: 'https://wildstack.bhavishy.dev');

class ApiError implements Exception {
  const ApiError(this.message, this.status);
  final String message;

  /// HTTP status, or 0 when the server could not be reached.
  final int status;
  @override
  String toString() => message;
}

/// Talks to the game server and keeps the session.
class Api {
  Api({String? base, this.session, this.onSession, http.Client? client})
      : base = Uri.parse(base ?? (kIsWeb ? Uri.base.origin : serverUrl)),
        _http = client ?? http.Client();
  final Uri base;
  final http.Client _http;

  /// Token of the signed-in player, saved between starts by [onSession].
  String? session;
  void Function(String?)? onSession;

  Map<String, String> get _headers => {
        if (!nativeCookies) 'origin': base.origin,
        if (!nativeCookies && session != null) 'cookie': 'ws_session=$session',
      };

  Future<Map<String, dynamic>> call(String path, [Map<String, dynamic>? body]) async {
    final http.Response res;
    try {
      final uri = base.resolve(path);
      // A free server may be asleep and take about a minute to wake.
      res = await (body == null ? _http.get(uri, headers: _headers) : _http.post(uri, headers: {..._headers, 'content-type': 'application/json'}, body: jsonEncode(body))).timeout(const Duration(seconds: 75));
    } catch (_) {
      throw const ApiError('Cannot reach the server. Check your connection', 0);
    }
    if (!nativeCookies) {
      final set = RegExp(r'(?:^|[,\s])ws_session=([^;,]*)').firstMatch(res.headers['set-cookie'] ?? '');
      if (set != null) {
        session = set[1]!.isEmpty ? null : set[1];
        onSession?.call(session);
      }
    }
    Object? data;
    try {
      data = jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {/* handled below */}
    if (data is! Map<String, dynamic>) throw ApiError('The server did not answer', res.statusCode);
    if (res.statusCode != 200) throw ApiError('${data['error'] ?? 'The server did not answer'}', res.statusCode);
    return data;
  }

  Future<void> ping() async {
    try {
      await _http.get(base.resolve('/healthz')).timeout(const Duration(seconds: 75));
    } catch (_) {/* only keeps the server awake */}
  }

  WebSocketChannel socket() => openSocket(base.replace(scheme: base.scheme == 'https' ? 'wss' : 'ws', path: '/ws'), _headers);

  /// Address that starts Google sign-in in the phone's browser. Only the app that knows [verifier] can finish it.
  Uri signInUri(String verifier) => base.resolve('/auth/google?app=${base64Url.encode(sha256.convert(ascii.encode(verifier)).bytes).replaceAll('=', '')}');
}
