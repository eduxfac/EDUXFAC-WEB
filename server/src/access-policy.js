// Every API family is explicitly mapped; unknown operations fail closed.
export function routePermission(method, path, body = {}, permissions = {}) {
  if (/^\/api\/inventory\/products\/[^/]+\/lots$/.test(path)||/^\/api\/inventory\/lots\/[^/]+\/expiry$/.test(path)) return ['lotExpiryEdit','editar'];
  if (/^\/api\/admin\/products\/[^/]+\/purchase-cost$/.test(path)) return ['purchaseCostEdit','editar'];
  const action = method === 'GET' || method === 'HEAD' ? 'ver' : method === 'DELETE' ? 'eliminar' : method === 'POST' ? 'crear' : 'editar';
  // A purchasing reader can open the same document from Compras or Reportes.
  // The handler still validates the document's company and assigned branch.
  if (method === 'GET' && /^\/api\/reports\/purchases\/[^/]+\/detail$/.test(path) && permissions.purchases?.ver) return ['purchases','ver'];
  if (method === 'GET' && path === '/api/reports/center/purchases' && permissions.purchases?.ver) return ['purchases','ver'];
  // Report readers may inspect the sale shown in their report without gaining
  // any permission to create, return or cancel sales. Financial redaction stays active.
  if (method === 'GET' && /^\/api\/sales\/[^/]+\/receipt$/.test(path) && !permissions.sales?.ver && permissions.reports?.ver) return ['reports','ver'];
  if (/^\/api\/sales\/[^/]+\/return$/.test(path)) return ['sales', String(body.tipo).toUpperCase() === 'TOTAL' ? 'eliminar' : 'editar'];
  if (path === '/api/cash/close') return ['cash', 'editar'];
  if (/^\/api\/inventory\/(adjustments|set-stock|repair-metadata)$/.test(path)) return ['inventory', 'editar'];
  if (/^\/api\/import\//.test(path)) return ['inventory', method === 'GET' ? 'ver' : 'editar'];
  if (/^\/api\/export\//.test(path)) return ['reports', 'ver'];
  if (/^\/api\/purchasing\/requirements(?:\/(?:generate|export|print))?$/.test(path)) return ['replenishment','ver'];
  if(path==='/api/sunat/schedule'&&method!=='GET')return ['settings','editar'];
  if(path.startsWith('/api/sunat/batches')&&method!=='GET')return ['settings','editar'];
  if(/^\/api\/sunat\/documents\/[^/]+\/note$/.test(path))return ['settings','editar'];
  if (/^\/api\/purchases\/[^/]+\/cancel$/.test(path)) return ['purchases','eliminar'];
  const families = [
    ['/api/management-expenses','reports'],
    ['/api/admin/services','services'], ['/api/services','sales'],
    ['/api/sunat','sales'],
    ['/api/admin/products', 'productsAdmin'], ['/api/admin/clients', 'customers'],
    ['/api/admin/suppliers', 'suppliers'], ['/api/admin/users', 'usersAdmin'],
    ['/api/admin/roles', 'usersAdmin'], ['/api/admin/branches', 'settings'],
    ['/api/inventory/alerts', 'alerts'], ['/api/inventory', 'inventory'],
    ['/api/purchasing', 'replenishment'], ['/api/purchase-orders', 'replenishment'],
    ['/api/purchases', 'purchases'], ['/api/internal-requests', 'transfers'],
    ['/api/transfers', 'transfers'], ['/api/reports', 'reports'],
    ['/api/dashboard', 'dashboard'], ['/api/settings', 'settings'],
    ['/api/cash', 'cash'], ['/api/sales', 'sales'], ['/api/products', 'sales'],
    ['/api/catalogs', 'productsAdmin'],
  ];
  for (const [prefix, module] of families) if (path === prefix || path.startsWith(prefix + '/')) return [module, action];
  return null;
}
