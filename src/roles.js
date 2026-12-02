// Roles. The Users tab's role column is read by the server into one of these
// codes; BE is the field user (code 'ba', kept so older data still matches).
export const ROLE_LABEL = {
  ba: 'BE',
  rtm: 'RTM',
  manager: 'Divisional manager',
  national: 'National manager',
  admin: 'Admin',
}
// Short names for chips and pickers
export const ROLE_SHORT = { ba: 'BE', rtm: 'RTM', manager: 'Div. manager', national: 'Nat. manager', admin: 'Admin' }
// Everyone who opens the manager view
export const MANAGER_ROLES = ['rtm', 'manager', 'national']
export const isManager = (role) => MANAGER_ROLES.includes(role)

// Where each role lands after signing in
export const homeFor = (user) => (user?.role === 'admin' ? '/admin' : isManager(user?.role) ? '/manager' : '/')
