resource "azurerm_mssql_server" "sql" {
  # The end makes the name unique in all of Azure. It stays the same for the same subscription and app.
  name                         = "${var.app_name}-sql-${substr(md5("${var.subscription_id}/${var.app_name}"), 0, 10)}"
  resource_group_name          = azurerm_resource_group.shop.name
  location                     = azurerm_resource_group.shop.location
  version                      = "12.0"
  administrator_login          = var.sql_username
  administrator_login_password = var.sql_password
  minimum_tls_version          = "1.2"
}

# 0.0.0.0 is Azure's special rule for "allow Azure services". It does not open the server to the internet.
resource "azurerm_mssql_firewall_rule" "azure" {
  name             = "AllowAzureServices"
  server_id        = azurerm_mssql_server.sql.id
  start_ip_address = "0.0.0.0"
  end_ip_address   = "0.0.0.0"
}

# Starts empty. Put a backup in with database/restore.ps1, or let the API create the tables when it starts.
resource "azurerm_mssql_database" "orders" {
  name                 = "ClothStoreOrders"
  server_id            = azurerm_mssql_server.sql.id
  sku_name             = "Basic"
  max_size_gb          = 2
  collation            = "SQL_Latin1_General_CP1_CI_AS"
  storage_account_type = "Geo"

  short_term_retention_policy {
    retention_days = 7
  }
}

resource "azurerm_management_lock" "orders" {
  count      = var.lock_database ? 1 : 0
  name       = "keep-orders"
  scope      = azurerm_mssql_database.orders.id
  lock_level = "CanNotDelete"
  notes      = "Holds all orders. Remove this lock first if you really want to delete the database."
}
