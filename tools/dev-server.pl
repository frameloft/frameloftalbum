#!/usr/bin/perl
# Tiny local web server for trying the app in a browser (no installs needed).
# Listens on 127.0.0.1 only, answers GET/HEAD only, and serves files from ../app only
# (paths are resolved and must stay inside that folder; symlinks out are refused).
use strict;
use warnings;
use IO::Socket::INET;
use Cwd qw(abs_path);
use File::Basename qw(dirname);

my $port = $ARGV[0] || 8765;
my $root = abs_path($ARGV[1] || dirname(abs_path($0)) . "/../app") or die "app folder not found\n";
my %types = (html => "text/html; charset=utf-8", js => "text/javascript; charset=utf-8", css => "text/css; charset=utf-8",
  svg => "image/svg+xml", png => "image/png", jpg => "image/jpeg", webmanifest => "application/manifest+json", json => "application/json");
my $srv = IO::Socket::INET->new(LocalAddr => "127.0.0.1", LocalPort => $port, Listen => 16, ReuseAddr => 1) or die "Cannot listen on $port: $!\n";
print "Frameloft Digital Albums: http://127.0.0.1:$port/\n";
$| = 1;
while (my $c = $srv->accept) {
  $c->timeout(10);
  my $line = <$c> // ""; my $hdr;
  while (defined($hdr = <$c>) && $hdr =~ /\S/) {}
  my ($method, $path) = $line =~ m{^(GET|HEAD) (/[^ ?#]*)} or do { print $c "HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"; close $c; next };
  $path =~ s/%([0-9A-Fa-f]{2})/chr(hex($1))/ge;
  $path = "/index.html" if $path eq "/";
  my $file = abs_path("$root$path");
  if (!$file || index($file, "$root/") != 0 || !-f $file || $path =~ /\.\./) {
    print $c "HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"; close $c; next;
  }
  my ($ext) = $file =~ /\.([a-z0-9]+)$/i;
  open(my $fh, "<:raw", $file) or do { close $c; next };
  local $/; my $body = <$fh>; close $fh;
  print $c "HTTP/1.1 200 OK\r\nContent-Type: " . ($types{lc($ext // "")} // "application/octet-stream") .
    "\r\nContent-Length: " . length($body) . "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n";
  print $c $body if $method eq "GET";
  close $c;
}
