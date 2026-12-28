/// What the server sends. Port of shared/protocol.ts.
library;

class Person {
  const Person(this.name, this.avatar);
  final String name;
  final String? avatar;
}

class Me extends Person {
  const Me(super.name, super.avatar, this.guest);
  factory Me.fromJson(Map<String, dynamic> j) => Me(j['name'] as String, j['avatar'] as String?, j['guest'] as bool);
  final bool guest;
}

class Profile {
  Profile.fromJson(Map<String, dynamic> j)
      : runs = j['runs'] as int,
        wins = j['wins'] as int,
        bestRound = j['bestRound'] as int,
        bestHand = (j['bestHand'] as num).toDouble(),
        versusPlayed = j['versusPlayed'] as int,
        versusWon = j['versusWon'] as int,
        coopPlayed = j['coopPlayed'] as int,
        coopWon = j['coopWon'] as int;
  final int runs, wins, bestRound, versusPlayed, versusWon, coopPlayed, coopWon;
  final double bestHand;
}

class BoardRow extends Person {
  BoardRow.fromJson(Map<String, dynamic> j)
      : round = j['round'] as int,
        total = (j['total'] as num).toDouble(),
        won = j['won'] as bool,
        you = j['you'] as bool,
        super(j['name'] as String, j['avatar'] as String?);
  final int round;
  final double total;
  final bool won;
  final bool you;
}

class Daily {
  Daily.fromJson(Map<String, dynamic> j)
      : date = j['date'] as String,
        seed = j['seed'] as String,
        deck = j['deck'] as String,
        rows = [for (final r in j['rows'] as List) BoardRow.fromJson(r as Map<String, dynamic>)],
        mine = j['mine'] == null ? null : (place: (j['mine'] as Map)['place'] as int, round: (j['mine'] as Map)['round'] as int, total: ((j['mine'] as Map)['total'] as num).toDouble());
  final String date, seed, deck;
  final List<BoardRow> rows;
  final ({int place, int round, double total})? mine;
}

class RoomPlayer extends Person {
  RoomPlayer.fromJson(Map<String, dynamic> j)
      : pid = j['pid'] as int,
        you = j['you'] as bool,
        host = j['host'] as bool,
        online = j['online'] as bool,
        ready = j['ready'] as bool,
        alive = j['alive'] as bool,
        done = j['done'] as bool,
        lives = j['lives'] as int,
        hands = j['hands'] as int,
        place = j['place'] as int?,
        score = (j['score'] as num).toDouble(),
        super(j['name'] as String, j['avatar'] as String?);
  final int pid, lives, hands;
  final int? place;
  final bool you, host, online, ready, alive, done;
  final double score;
}

class RoundResult {
  RoundResult.fromJson(Map<String, dynamic> j)
      : round = j['round'] as int,
        rows = [for (final r in (j['rows'] as List).cast<Map<String, dynamic>>()) (pid: r['pid'] as int, score: (r['score'] as num).toDouble(), lost: r['lost'] as bool, out: r['out'] as bool)],
        team = j['team'] == null ? null : (score: ((j['team'] as Map)['score'] as num).toDouble(), target: ((j['team'] as Map)['target'] as num).toDouble(), passed: (j['team'] as Map)['passed'] as bool);
  final int round;
  final List<({int pid, double score, bool lost, bool out})> rows;
  final ({double score, double target, bool passed})? team;
}

class RoomView {
  RoomView.fromJson(Map<String, dynamic> j)
      : code = j['code'] as String,
        mode = j['mode'] as String,
        open = j['open'] as bool,
        deck = j['deck'] as String,
        lives = j['lives'] as int,
        phase = j['phase'] as String,
        round = j['round'] as int,
        left = (j['left'] as num?)?.toInt(),
        players = [for (final p in j['players'] as List) RoomPlayer.fromJson(p as Map<String, dynamic>)],
        team = j['team'] == null ? null : (score: ((j['team'] as Map)['score'] as num).toDouble(), target: ((j['team'] as Map)['target'] as num).toDouble(), lives: (j['team'] as Map)['lives'] as int),
        last = j['last'] == null ? null : RoundResult.fromJson(j['last'] as Map<String, dynamic>),
        teamWon = j['teamWon'] as bool?;
  final String code, mode, deck, phase;
  final bool open;
  final int lives, round;

  /// Milliseconds until the current phase ends by itself.
  final int? left;
  final List<RoomPlayer> players;
  final ({double score, double target, int lives})? team;
  final RoundResult? last;
  final bool? teamWon;
  RoomPlayer? get me {
    for (final p in players) {
      if (p.you) return p;
    }
    return null;
  }
}
