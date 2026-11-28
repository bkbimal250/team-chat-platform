import 'package:flutter/material.dart';

import '../../data/phone_number.dart';
import '../../../../theme/tokens/gc_spacing.dart';

class CountryPhoneField extends StatelessWidget {
  const CountryPhoneField({
    super.key,
    required this.country,
    required this.controller,
    required this.onCountryChanged,
    this.enabled = true,
    this.label = 'Phone number',
  });

  final DialCountry country;
  final TextEditingController controller;
  final ValueChanged<DialCountry> onCountryChanged;
  final bool enabled;
  final String label;

  Future<void> _pick(BuildContext context) async {
    final selected = await showModalBottomSheet<DialCountry>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _CountryPickerSheet(selected: country),
    );
    if (selected != null) onCountryChanged(selected);
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        OutlinedButton(
          onPressed: enabled ? () => _pick(context) : null,
          child: Align(
            alignment: Alignment.centerLeft,
            child: Text(
              '${flagEmoji(country.code)}  ${country.name}  (+${country.dial})',
            ),
          ),
        ),
        const SizedBox(height: GcSpacing.sm),
        TextField(
          controller: controller,
          enabled: enabled,
          keyboardType: TextInputType.phone,
          textInputAction: TextInputAction.next,
          autofillHints: const [AutofillHints.telephoneNumber],
          decoration: InputDecoration(
            labelText: label,
            hintText: 'Mobile number',
            prefixText: '+${country.dial} ',
          ),
        ),
      ],
    );
  }
}

class _CountryPickerSheet extends StatefulWidget {
  const _CountryPickerSheet({required this.selected});

  final DialCountry selected;

  @override
  State<_CountryPickerSheet> createState() => _CountryPickerSheetState();
}

class _CountryPickerSheetState extends State<_CountryPickerSheet> {
  final _query = TextEditingController();
  late List<DialCountry> _matches = kDialCountries;

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.75,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.all(GcSpacing.md),
              child: TextField(
                controller: _query,
                autofocus: true,
                decoration: const InputDecoration(
                  labelText: 'Search country or +code',
                  prefixIcon: Icon(Icons.search),
                ),
                onChanged: (value) {
                  setState(() => _matches = filterDialCountries(value));
                },
              ),
            ),
            Expanded(
              child: _matches.isEmpty
                  ? const Center(child: Text('No matching countries'))
                  : ListView.builder(
                      itemCount: _matches.length,
                      itemBuilder: (context, index) {
                        final item = _matches[index];
                        return ListTile(
                          selected: item.code == widget.selected.code,
                          title: Text(
                            '${flagEmoji(item.code)}  ${item.name}',
                          ),
                          trailing: Text('+${item.dial}'),
                          onTap: () => Navigator.pop(context, item),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
