output "alb_dns_name" {
  description = "Point the domain's DNS (CNAME or Route 53 alias) here."
  value       = aws_lb.main.dns_name
}

output "ecr_web_repository" {
  value = aws_ecr_repository.app["web"].repository_url
}

output "ecr_worker_repository" {
  value = aws_ecr_repository.app["worker"].repository_url
}

output "ecs_cluster" {
  value = aws_ecs_cluster.main.name
}

output "migrate_task_definition" {
  value = aws_ecs_task_definition.migrate.family
}

output "private_subnets" {
  value = module.vpc.private_subnets
}

output "app_security_group" {
  value = aws_security_group.app.id
}

output "documents_bucket" {
  value = aws_s3_bucket.documents.bucket
}

output "rds_endpoint" {
  value = aws_db_instance.main.address
}

output "app_secret_arn" {
  description = "Secrets Manager secret with DATABASE_URL, AUTH_SECRET, APP_ENCRYPTION_KEY and the optional SMTP/Telegram values."
  value       = aws_secretsmanager_secret.app.arn
}
