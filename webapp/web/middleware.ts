import { NextRequest, NextResponse } from 'next/server';

// Without a session cookie, every page goes to the sign-in screen (the API still checks the session itself).
// Static brand files and icons stay public so the sign-in screen can show them, and so does /p/<activity>:
// the public point prod, which the site's IP restriction alone protects.
// Behind Apache, request.url holds the internal address (127.0.0.1:port), so redirects are built
// from the address the visitor used (Host / X-Forwarded-* set by the proxy).
function redirect(request: NextRequest, path: string) {
  const headers = request.headers;
  const host = headers.get('x-forwarded-host')?.split(',')[0].trim() || headers.get('host') || request.nextUrl.host;
  const proto = headers.get('x-forwarded-proto')?.split(',')[0].trim() || request.nextUrl.protocol.replace(':', '');
  return NextResponse.redirect(`${proto}://${host}${path}`);
}

export function middleware(request: NextRequest) {
  const signedIn = request.cookies.has('pp_session');
  const onLogin = request.nextUrl.pathname === '/login';
  if (!signedIn && !onLogin) return redirect(request, '/login');
  if (signedIn && onLogin) return redirect(request, '/');
  return NextResponse.next();
}

export const config = { matcher: ['/((?!api|_next|brand/|p/|favicon.ico|icon.png|apple-icon.png).*)'] };
