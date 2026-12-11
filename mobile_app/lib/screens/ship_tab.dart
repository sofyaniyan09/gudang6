import 'dart:async';
import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../main.dart';
import '../widgets/glass_card.dart';
import 'containers_page.dart';
import '../utils/route_observer.dart';
import '../utils/app_locale.dart';

class ShipTab extends StatefulWidget {
  const ShipTab({super.key});

  @override
  State<ShipTab> createState() => _ShipTabState();
}

class _ShipTabState extends State<ShipTab> with RouteAware, TitleUpdater<ShipTab> {
  RealtimeChannel? _realtimeChannel;
  Timer? _realtimeDebounce;
  @override
  String get pageTitle => AppLocale.t('fleet_list');

  bool _isLoading = true;
  List<Map<String, dynamic>> _ships = [];

  @override
  void initState() {
    super.initState();
    _fetchShips();
    _setupRealtime();
  }

  void _setupRealtime() {
    _realtimeChannel = supabase.channel('public:penerimaan_kapal_ships')
      ..onPostgresChanges(
          event: PostgresChangeEvent.all,
          schema: 'public',
          table: 'penerimaan_kapal',
          callback: (payload) {
            _realtimeDebounce?.cancel();
            _realtimeDebounce = Timer(const Duration(milliseconds: 1500), () {
              if (mounted) _fetchShips();
            });
          })
      ..subscribe();
  }
  
  @override
  void dispose() {
    _realtimeDebounce?.cancel();
    _realtimeChannel?.unsubscribe();
    super.dispose();
  }

  Future<void> _fetchShips() async {
    if (!mounted) return;
    if (_ships.isEmpty) {
      setState(() {
        _isLoading = true;
      });
    }

    try {
      final response = await supabase.rpc('get_ships_summary');
      final List<dynamic> rows = response as List<dynamic>;

      final List<Map<String, dynamic>> uniqueShips = [];
      for (var row in rows) {
        final rawName = row['nama_file']?.toString() ?? '';
        final cleanName = _cleanShipName(rawName);
        if (cleanName.isNotEmpty) {
          uniqueShips.add({
            'raw_nama_file': rawName,
            'clean_name': cleanName,
            'total_items': (row['total_items'] as num?)?.toInt() ?? 0,
            'inspected_items': (row['inspected_items'] as num?)?.toInt() ?? 0,
            'total_containers': (row['total_containers'] as num?)?.toInt() ?? 0,
          });
        }
      }

      if (mounted) {
        setState(() {
          _ships = uniqueShips;
        });
      }
    } catch (e) {
      if (mounted && _ships.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(AppLocale.t('connection_unstable')),
            backgroundColor: Colors.redAccent,
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _isLoading = false;
        });
      }
    }
  }

  String _cleanShipName(String rawName) {
    if (rawName.isEmpty) return '';
    return rawName.replaceAll(RegExp(r'\.[^.]+$'), '');
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      bottom: false,
      child: Column(
        children: [
          Expanded(
            child: _isLoading
                ? Center(
                    child: CircularProgressIndicator(color: Theme.of(context).colorScheme.primary))
                : _ships.isEmpty
                    ? Center(
                        child: Text(AppLocale.t('no_fleet_data'),
                            style: TextStyle(color: Colors.grey)))
                    : RefreshIndicator(
                        onRefresh: _fetchShips,
                        color: Theme.of(context).colorScheme.primary,
                        child: ListView.builder(
                          padding: const EdgeInsets.all(24),
                          itemCount: _ships.length,
                          itemBuilder: (context, index) {
                            final ship = _ships[index];

                            return GestureDetector(
                              onTap: () {
                                Navigator.push(
                                  context,
                                  MaterialPageRoute(
                                    builder: (context) => ContainersPage(
                                      namaFile: ship['raw_nama_file'],
                                      cleanName: ship['clean_name'],
                                    ),
                                  ),
                                );
                              },
                              child: Padding(
                                padding: const EdgeInsets.only(bottom: 16.0),
                                child: GlassCard(
                                  padding: const EdgeInsets.all(16),
                                  child: Row(
                                    children: [
                                      Container(
                                        width: 56,
                                        height: 56,
                                        decoration: BoxDecoration(
                                          color: Theme.of(context).colorScheme.primary
                                              .withOpacity(0.2),
                                          borderRadius:
                                              BorderRadius.circular(16),
                                        ),
                                        child: Icon(
                                            Icons.directions_boat_filled_rounded,
                                            color: Theme.of(context).colorScheme.primary,
                                            size: 28),
                                      ),
                                      SizedBox(width: 16),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              ship['clean_name'],
                                              style: TextStyle(
                                                fontSize: 16,
                                                fontWeight: FontWeight.w800,
                                                color: Theme.of(context).colorScheme.onSurface,
                                              ),
                                              maxLines: 2,
                                              overflow: TextOverflow.ellipsis,
                                            ),
                                            SizedBox(height: 6),
                                            Text(
                                              '${ship['total_containers'] ?? 0} ${AppLocale.t('container')}',
                                              style: TextStyle(
                                                fontSize: 12,
                                                color: Theme.of(context).colorScheme.onSurface
                                                    .withOpacity(0.6),
                                              ),
                                            ),
                                            SizedBox(height: 12),
                                            Row(
                                              children: [
                                                Expanded(
                                                  child: LinearProgressIndicator(
                                                    value: (ship['total_items'] as int) > 0 ? ((ship['inspected_items'] as int) / (ship['total_items'] as int)) : 0.0,
                                                    backgroundColor: Theme.of(context).colorScheme.onSurface.withOpacity(0.1),
                                                    valueColor: AlwaysStoppedAnimation<Color>(Theme.of(context).colorScheme.primary),
                                                    minHeight: 4,
                                                    borderRadius: BorderRadius.circular(2),
                                                  ),
                                                ),
                                                SizedBox(width: 8),
                                                Text(
                                                  '${(ship['total_items'] as int) > 0 ? (((ship['inspected_items'] as int) / (ship['total_items'] as int)) * 100).round() : 0}%',
                                                  style: TextStyle(
                                                    fontSize: 12,
                                                    fontWeight: FontWeight.bold,
                                                    color: Theme.of(context).colorScheme.onSurface,
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ],
                                        ),
                                      ),
                                      Icon(Icons.chevron_right,
                                          color: Theme.of(context).colorScheme.primary),
                                    ],
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
                      ),
          ),
        ],
      ),
    );
  }
}
