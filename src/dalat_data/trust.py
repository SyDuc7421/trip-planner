"""Quy tắc tin cậy: nguồn độc lập, điểm, mức hiển thị. Không đụng database."""

from hashlib import blake2b

from .text import norm

SHINGLE_WORDS = 5


def shingles(text: str) -> frozenset[int]:
    """Dấu vân tay của bài: mỗi cụm 5 từ liên tiếp thành một số 64 bit."""
    words = norm(text).split()
    return frozenset(
        int.from_bytes(blake2b(" ".join(words[i : i + SHINGLE_WORDS]).encode(), digest_size=8).digest(), signed=True)
        for i in range(len(words) - SHINGLE_WORDS + 1)
    )
