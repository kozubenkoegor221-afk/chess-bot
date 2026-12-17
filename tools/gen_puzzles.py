import chess, random, json, sys
from multiprocessing import Pool

VAL = {chess.PAWN:1, chess.KNIGHT:3, chess.BISHOP:3, chess.ROOK:5, chess.QUEEN:9, chess.KING:0}

def material(b, color):
    return sum(VAL[p.piece_type] for p in b.piece_map().values() if p.color == color)

def pick_move(b, rng):
    moves = list(b.legal_moves)
    # mildly sensible play: prefer captures of higher value, avoid hanging queen naively
    if rng.random() < 0.55:
        caps = [m for m in moves if b.is_capture(m)]
        if caps:
            def gain(m):
                victim = b.piece_at(m.to_square)
                v = VAL[victim.piece_type] if victim else 1
                return v - 0.1 * VAL[b.piece_at(m.from_square).piece_type]
            caps.sort(key=gain, reverse=True)
            return caps[0] if rng.random() < 0.7 else rng.choice(caps)
    return rng.choice(moves)

def mates_in_1(b):
    out = []
    for m in b.legal_moves:
        b.push(m)
        if b.is_checkmate():
            out.append(m)
        b.pop()
    return out

def has_mate_in_1(b):
    for m in b.legal_moves:
        b.push(m)
        mate = b.is_checkmate()
        b.pop()
        if mate:
            return True
    return False

def mate_in_2_moves(b):
    """first moves that force mate next move (and are not mate themselves)"""
    good = []
    for m in b.legal_moves:
        b.push(m)
        if b.is_checkmate() or b.is_game_over():
            b.pop(); continue
        ok = True
        for r in b.legal_moves:
            b.push(r)
            if not has_mate_in_1(b):
                ok = False
            b.pop()
            if not ok:
                break
        b.pop()
        if ok:
            good.append(m)
    return good

def balanced(b):
    w, bl = material(b, chess.WHITE), material(b, chess.BLACK)
    stm = b.turn
    diff = material(b, stm) - material(b, not stm)
    # avoid absurd positions: attacker not hugely ahead, enough pieces on board
    return -3 <= diff <= 7 and (w + bl) >= 14

def worker(seed):
    rng = random.Random(seed)
    m1, m2 = [], []
    for g in range(60):
        b = chess.Board()
        got1 = got2 = False
        for ply in range(90):
            if b.is_game_over():
                break
            if ply >= 12 and balanced(b) and not b.is_check():
                mm = mates_in_1(b)
                if len(mm) == 1 and not got1 and rng.random() < 0.5:
                    got1 = True
                    m1.append({"fen": b.fen(), "first": [mm[0].uci()]})
                elif not mm and not got2:
                    # only test promising positions: several checks available
                    checks = sum(1 for m in b.legal_moves if b.gives_check(m))
                    if checks >= 2 and b.legal_moves.count() <= 45:
                        good = mate_in_2_moves(b)
                        if len(good) == 1:
                            first = good[0]
                            b.push(first)
                            # opponent reply: the one leaving fewest mating answers (hardest)
                            best_r, best_n = None, 99
                            for r in b.legal_moves:
                                b.push(r)
                                n = len(mates_in_1(b))
                                b.pop()
                                if n < best_n:
                                    best_r, best_n = r, n
                            b.pop()
                            got2 = True
                            m2.append({"fen": b.fen(), "first": [first.uci()], "reply": best_r.uci()})
            b.push(pick_move(b, rng))
    return m1, m2

if __name__ == "__main__":
    n = int(sys.argv[1]); out = sys.argv[2]
    with Pool() as p:
        res = p.map(worker, range(1000, 1000 + n))
    m1 = {}; m2 = {}
    for a, c in res:
        for x in a: m1[x["fen"]] = x
        for x in c: m2[x["fen"]] = x
    json.dump({"m1": list(m1.values()), "m2": list(m2.values())}, open(out, "w"))
    print(len(m1), len(m2))
