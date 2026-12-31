output "website" {
  value = "https://${azurerm_linux_web_app.site.default_hostname}"
}

output "sql_server" {
  value = azurerm_mssql_server.sql.fully_qualified_domain_name
}
