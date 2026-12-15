import { NextProxy, NextRequest, NextResponse, ProxyConfig } from 'next/server'

import { getMaintenanceConfig } from '@/lib/maintenance/config'
import { renderMaintenancePage } from '@/lib/maintenance/page'

// import { auth } from '@/lib/auth'

export const config: ProxyConfig = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes: `/api` itself or `/api/...`, not a profile such as `/apinya`)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt (metadata files)
     */
    '/((?!api(?:/|$)|_next/static|_next/image|favicon\\.ico|sitemap\\.xml|robots\\.txt).*)',
  ],
}

const AUTH_PATHS = new Set(['/signin', '/signup'])

export const proxy: NextProxy = (request: NextRequest) => {
  // Maintenance mode answers every page with a static document, without rendering the app, since
  // the database and the root layout may be down.
  const maintenance = getMaintenanceConfig()
  if (maintenance.enabled) {
    return new NextResponse(renderMaintenancePage({ until: maintenance.until }), {
      status: 503,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'retry-after': '300',
      },
    })
  }

  const headers = new Headers(request.headers)
  headers.set('x-pathname', request.nextUrl.pathname)
  headers.set('x-url', request.nextUrl.toString())

  // Auth.js only has one error page (/signin). If this attempt started on
  // signup, send it there before this visit overwrites the intent cookie.
  if (
    request.nextUrl.pathname === '/signin' &&
    request.nextUrl.searchParams.has('error') &&
    request.cookies.get('auth.intent')?.value === 'signup'
  ) {
    const url = request.nextUrl.clone()
    url.pathname = '/signup'
    return NextResponse.redirect(url)
  }

  const response = NextResponse.next({
    request: {
      headers,
    },
  })

  // check if the page is a signin or signup page and include the correct auth intent in cookies
  if (AUTH_PATHS.has(request.nextUrl.pathname)) {
    response.cookies.set('auth.intent', request.nextUrl.pathname.replace(/^\//, ''))
  }

  return response
}
