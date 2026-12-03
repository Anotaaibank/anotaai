param(
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-z]{20}$')][string]$ProjectRef,
 [Parameter(Mandatory=$true)][guid]$OriginalOwnerId,
 [Parameter(Mandatory=$true)][string]$Email
)
$ErrorActionPreference = 'Stop'
$Email = $Email.Trim().ToLowerInvariant()
if ($Email -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$' -or $Email.Length -gt 254) { throw 'E-mail invalido.' }
$projectDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$outputDirectory = Join-Path $projectDirectory '.data'
$configPath = Join-Path $outputDirectory 'fleet-private-auth.supabase.json'
$serverPath = Join-Path $outputDirectory 'fleet-private-auth.server.env'
foreach ($item in @($configPath,$serverPath)) { if (Test-Path -LiteralPath $item) { throw 'Ja existem arquivos de configuracao. Preserve-os; nao foram sobrescritos.' } }
$firstSecure = Read-Host 'Crie uma senha EXCLUSIVA da Minha Frota (15 a 128 caracteres)' -AsSecureString
$secondSecure = Read-Host 'Confirme a nova senha da Minha Frota' -AsSecureString
$firstPtr = [IntPtr]::Zero
$secondPtr = [IntPtr]::Zero
try {
 $firstPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($firstSecure)
 $secondPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secondSecure)
 $first = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($firstPtr)
 $second = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secondPtr)
 if ($first -cne $second -or $first.Length -lt 15 -or $first.Length -gt 128) { throw 'Senhas diferentes ou tamanho invalido. Nada foi gravado.' }
 $salt = New-Object byte[] 16
 $bridge = New-Object byte[] 32
 $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
 try { $rng.GetBytes($salt); $rng.GetBytes($bridge) } finally { $rng.Dispose() }
 $derivation = [Security.Cryptography.Rfc2898DeriveBytes]::new($first,$salt,600000,[Security.Cryptography.HashAlgorithmName]::SHA256)
 try { $derived = $derivation.GetBytes(32) } finally { $derivation.Dispose() }
 function Base64Url([byte[]]$Value) { return [Convert]::ToBase64String($Value).TrimEnd('=').Replace('+','-').Replace('/','_') }
 $bridgeKey = Base64Url $bridge
 $passwordHash = 'pbkdf2_sha256$600000$' + (Base64Url $salt) + '$' + (Base64Url $derived)
 $config = @{bridgeKey=$bridgeKey;email=$Email;passwordHash=$passwordHash} | ConvertTo-Json -Compress
 $configFile = @{MINHA_FROTA_PRIVATE_AUTH=$config} | ConvertTo-Json
 $serverFile = 'ANOTA_FLEET_AUTH_URL=https://' + $ProjectRef + '.supabase.co' + [Environment]::NewLine + 'ANOTA_FLEET_BRIDGE_SECRET=' + $bridgeKey + [Environment]::NewLine + 'ANOTA_FLEET_LOGIN_EMAIL=' + $Email + [Environment]::NewLine + 'ANOTA_FLEET_DATA_OWNER_ID=' + $OriginalOwnerId + [Environment]::NewLine
 [IO.Directory]::CreateDirectory($outputDirectory) | Out-Null
 $encoding = New-Object Text.UTF8Encoding $false
 [IO.File]::WriteAllText($configPath,$configFile,$encoding)
 [IO.File]::WriteAllText($serverPath,$serverFile,$encoding)
 Write-Host 'Configuracao criada SOMENTE em .data; senha nao gravada nem mostrada.'
 Write-Host 'Os dois arquivos contem segredos: nao envie no chat, GitHub ou imagem Docker.'
 Write-Host 'Nenhuma conta, senha, banco ou servico existente foi alterado.'
} finally {
 if ($firstPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($firstPtr) }
 if ($secondPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secondPtr) }
 $first = $null; $second = $null
 $firstSecure.Dispose(); $secondSecure.Dispose()
}
