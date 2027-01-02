import ipaddress

from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.utils.env import is_production


def client_ip(request: Request) -> str:
    """Return the caller's address for rate limiting.

    In production every socket comes from the ingress proxy, which appends the
    real peer to X-Forwarded-For. Earlier entries are caller-supplied, so only
    the last one is trusted.
    """
    if is_production():
        forwarded = ",".join(request.headers.getlist("x-forwarded-for")).rsplit(",", 1)[-1].strip()
        try:
            return str(ipaddress.ip_address(forwarded))
        except ValueError:
            pass
    return get_remote_address(request)


limiter = Limiter(key_func=client_ip)
