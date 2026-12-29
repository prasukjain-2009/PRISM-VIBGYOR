$ErrorActionPreference = 'Stop'
$previousKey = $env:OPENAI_KEY
try {
    if (!$env:OPENAI_KEY) {
        $env:OPENAI_KEY = [Environment]::GetEnvironmentVariable('OPENAI_KEY', 'User')
    }
    if (-not ($env:OPENAI_API_KEY -or $env:OPENAI_KEY -or $env:OPENAI)) {
        $secret = Read-Host 'OpenAI API key' -AsSecureString
        if (!$secret.Length) { throw 'API key required' }
        $env:OPENAI_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
        $secret.Dispose()
    }
    node "$PSScriptRoot/index.mjs" --api-key
} finally {
    $env:OPENAI_KEY = $previousKey
}
